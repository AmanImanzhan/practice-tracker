import {
  ErrorCode,
  fetchProducts,
  finishTransaction,
  getAvailablePurchases,
  getPendingTransactionsIOS,
  initConnection,
  purchaseErrorListener,
  purchaseUpdatedListener,
  requestPurchase,
  restorePurchases as restoreStorePurchases,
  type Purchase,
} from 'expo-iap';
import { Platform } from 'react-native';
import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { PurchaseError } from '../lib/purchaseErrors';
import { FULL_ACCESS_SKU } from '../lib/iap';
import { USER_CANCELLED_CODE } from './supabase/SupabaseAuthRepository';
import type { PurchaseRepository } from './interfaces/PurchaseRepository';

// initConnection() must run before any other IAP call, and only needs to happen once
// for the app's lifetime — cached so repeated purchase/restore calls don't repeat it.
let connectionReady: Promise<void> | null = null;
// A failed attempt (offline at launch, say) is not cached, so the next call tries again.
function ensureConnection(): Promise<void> {
  if (!connectionReady) {
    connectionReady = initConnection().then(
      () => undefined,
      (error) => {
        connectionReady = null;
        throw error;
      }
    );
  }
  return connectionReady;
}

// Server verification gets its own deadline so a stalled request ends in the
// "No connection" message instead of an endless spinner.
const VERIFY_TIMEOUT_MS = 20_000;

const STORE_NETWORK_CODES: string[] = [
  ErrorCode.NetworkError,
  ErrorCode.ServiceTimeout,
  ErrorCode.ServiceDisconnected,
  ErrorCode.ConnectionClosed,
];

/** Wraps any error from the store side (StoreKit / expo-iap) in a PurchaseError. */
function toStoreError(error: unknown): PurchaseError {
  if (error instanceof PurchaseError) return error;
  const code = (error as { code?: string } | null)?.code;
  return new PurchaseError(code && STORE_NETWORK_CODES.includes(code) ? 'network' : 'store', error);
}

async function readResponseBody(response: unknown): Promise<string> {
  try {
    return await (response as Response).text();
  } catch {
    return '<unreadable body>';
  }
}

function transactionIdOf(purchase: Purchase): string {
  // Only iOS purchases exist in this app (no Android build yet), and PurchaseIOS always
  // carries transactionId — this cast just narrows past the PurchaseAndroid half of the
  // union, which doesn't have that field at all.
  return (purchase as { transactionId: string }).transactionId;
}

/** Asks verify-purchase to confirm the transaction and unlock this account. Throws a
 *  PurchaseError (already-linked / network / server) — the technical cause, including
 *  the Edge Function's status and response body, only goes to console.warn. */
async function verifyOnServer(purchase: Purchase): Promise<void> {
  let error: unknown;
  try {
    ({ error } = await supabase.functions.invoke('verify-purchase', {
      body: { transactionId: transactionIdOf(purchase) },
      timeout: VERIFY_TIMEOUT_MS,
    }));
  } catch (thrown) {
    error = thrown;
  }
  if (!error) return;

  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response;
    const status = response?.status;
    console.warn(`verify-purchase returned ${status}:`, await readResponseBody(response));
    throw new PurchaseError(status === 409 ? 'already-linked' : 'server', error);
  }
  if (error instanceof FunctionsFetchError) {
    // fetch() itself failed: offline, DNS, or the timeout above aborted the request.
    console.warn('verify-purchase could not be reached:', error.context ?? error);
    throw new PurchaseError('network', error);
  }
  // FunctionsRelayError or anything unexpected.
  console.warn('verify-purchase failed:', error);
  throw new PurchaseError('server', error);
}

export class ExpoIapPurchaseRepository implements PurchaseRepository {
  async purchaseFullAccess(): Promise<void> {
    let products: Awaited<ReturnType<typeof fetchProducts>>;
    try {
      await ensureConnection();
      // requestPurchase() looks the SKU up in the native module's own product cache,
      // which is only populated by fetchProducts() — skipping this makes every purchase
      // fail with ErrorCode.SkuNotFound even for a perfectly real, live product.
      products = await fetchProducts({ skus: [FULL_ACCESS_SKU], type: 'in-app' });
    } catch (error) {
      console.warn('Could not load the Full Access product:', error);
      throw toStoreError(error);
    }
    if (!products?.some((product) => product.id === FULL_ACCESS_SKU)) {
      // A product just created in App Store Connect can take a few hours to propagate.
      console.warn(`Product ${FULL_ACCESS_SKU} was not returned by the store.`);
      throw new PurchaseError('unavailable');
    }

    await new Promise<void>((resolve, reject) => {
      const updateSub = purchaseUpdatedListener(async (purchase) => {
        if (purchase.productId !== FULL_ACCESS_SKU) return;
        cleanup();
        try {
          // Throws before finishTransaction on any failure (409 included), so the
          // transaction stays in StoreKit's queue for a later retry or restore.
          await verifyOnServer(purchase);
        } catch (error) {
          reject(error);
          return;
        }
        try {
          await finishTransaction({ purchase, isConsumable: false });
        } catch (error) {
          // The server already unlocked the account; an unfinished transaction is
          // picked up and finished on the next launch.
          console.warn('Could not finish the verified Full Access transaction:', error);
        }
        resolve();
      });

      const errorSub = purchaseErrorListener((error) => {
        cleanup();
        if (error.code === ErrorCode.UserCancelled) {
          reject(Object.assign(new Error('Purchase was cancelled.'), { code: USER_CANCELLED_CODE }));
        } else {
          console.warn('Store reported a purchase error:', error);
          reject(toStoreError(error));
        }
      });

      function cleanup() {
        updateSub.remove();
        errorSub.remove();
      }

      requestPurchase({ request: { apple: { sku: FULL_ACCESS_SKU } }, type: 'in-app' }).catch((error) => {
        cleanup();
        if ((error as { code?: string } | null)?.code === ErrorCode.UserCancelled) {
          reject(Object.assign(new Error('Purchase was cancelled.'), { code: USER_CANCELLED_CODE }));
          return;
        }
        console.warn('requestPurchase failed:', error);
        reject(toStoreError(error));
      });
    });
  }

  async restoreFullAccess(): Promise<boolean> {
    let purchases: Purchase[];
    try {
      await ensureConnection();
      await restoreStorePurchases();
      purchases = await getAvailablePurchases();
    } catch (error) {
      console.warn('Could not load purchases from the store:', error);
      throw toStoreError(error);
    }
    const purchase = purchases.find((p) => p.productId === FULL_ACCESS_SKU);
    if (!purchase) return false;

    // Throws before finishTransaction on any failure (409 included).
    await verifyOnServer(purchase);
    try {
      await finishTransaction({ purchase, isConsumable: false });
    } catch {
      // Already finished by a previous run — not worth surfacing.
    }
    return true;
  }

  async processUnfinishedPurchases(): Promise<boolean> {
    // One run at a time: the caller may fire this again (remount, user switch) before the
    // previous run finishes, and two runs would verify and finish the same transaction twice.
    if (!unfinishedRun) {
      unfinishedRun = runUnfinishedPurchases().finally(() => {
        unfinishedRun = null;
      });
    }
    return unfinishedRun;
  }

  async getFullAccessPriceLabel(): Promise<string | null> {
    // Only a successful lookup is cached — a transient failure (offline at launch, say)
    // must not permanently stick the UI with a price-less label for the rest of the session.
    if (cachedPriceLabel) return cachedPriceLabel;
    cachedPriceLabel = await fetchFullAccessPriceLabel();
    return cachedPriceLabel;
  }
}

let unfinishedRun: Promise<boolean> | null = null;

async function runUnfinishedPurchases(): Promise<boolean> {
  // iOS only for now: verify-purchase only knows how to check App Store transactions.
  // Android (Google Play acknowledgement) needs its own server branch first.
  if (Platform.OS !== 'ios') return false;

  try {
    await ensureConnection();
    // StoreKit's unfinished-transaction queue only — not getAvailablePurchases(), which
    // also returns every already-finished non-consumable and would re-verify the same
    // purchase on every launch.
    const pending = await getPendingTransactionsIOS();
    // 'pending' is Ask to Buy / deferred: not paid yet, nothing to unlock until it
    // flips to 'purchased' (StoreKit then queues it again).
    const fullAccess = pending.filter((p) => p.productId === FULL_ACCESS_SKU && p.purchaseState === 'purchased');

    let verifiedAny = false;
    for (const purchase of fullAccess) {
      try {
        await verifyOnServer(purchase);
        verifiedAny = true;
        // Finish only after the server confirmed it — finishing first would drop the
        // transaction from the queue with nothing recorded server-side.
        await finishTransaction({ purchase, isConsumable: false });
      } catch (error) {
        // Silent by design: this runs on every launch, so the user is never shown an
        // alert from here. A 409 (purchase linked to another account) also lands here
        // and simply stays unfinished — that account can still restore it.
        console.warn('Could not verify an unfinished Full Access purchase; will retry on next launch:', error);
      }
    }
    return verifiedAny;
  } catch (error) {
    // Offline, store unavailable, etc. — the transaction stays queued for next time.
    console.warn('Could not check for unfinished purchases:', error);
    return false;
  }
}

let cachedPriceLabel: string | null = null;
async function fetchFullAccessPriceLabel(): Promise<string | null> {
  try {
    await ensureConnection();
    const products = await fetchProducts({ skus: [FULL_ACCESS_SKU], type: 'in-app' });
    const product = products?.find((p) => p.id === FULL_ACCESS_SKU);
    return (product as { displayPrice?: string } | undefined)?.displayPrice ?? null;
  } catch {
    // Offline, store unreachable, etc. — caller falls back to a price-less label.
    return null;
  }
}
