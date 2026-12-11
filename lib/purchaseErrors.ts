// User-facing errors for the Full Access purchase and Restore Purchases flows.
// The repository turns every technical failure (Edge Function status codes, StoreKit
// errors, network failures) into a PurchaseError; screens show only its message.
// Technical details go to console.warn — never into an Alert.

export type PurchaseErrorKind =
  | 'already-linked' // verify-purchase 409: this store purchase belongs to another account
  | 'network' // offline, timeout, Supabase/App Store unreachable
  | 'server' // verify-purchase failed for any other reason
  | 'store' // StoreKit refused or failed the payment itself
  | 'unavailable'; // the Full Access product could not be loaded from the store

const MESSAGES: Record<PurchaseErrorKind, string> = {
  'already-linked':
    'This purchase is already linked to another Practice Tracker account. Sign in to that account to use Full Access.',
  network: 'No connection. Please check your internet and try again.',
  server:
    "We couldn't verify your purchase right now. Please try again later or use Restore Purchases in Settings.",
  store: "The purchase couldn't be completed. Please try again.",
  unavailable: "Full Access isn't available right now. Please try again later.",
};

export class PurchaseError extends Error {
  readonly kind: PurchaseErrorKind;

  constructor(kind: PurchaseErrorKind, cause?: unknown) {
    super(MESSAGES[kind]);
    this.name = 'PurchaseError';
    this.kind = kind;
    (this as { cause?: unknown }).cause = cause;
  }
}

/** The text to show the user for any error thrown by the purchase repository. Anything
 *  that isn't a PurchaseError is unexpected, so it gets the generic store message. */
export function purchaseErrorMessage(error: unknown): string {
  return error instanceof PurchaseError ? error.message : MESSAGES.store;
}
