// On since 1.1 — purchases go through StoreKit and are verified server-side by the
// verify-purchase Edge Function. Was off in 1.0 (paid-apps agreement not active yet);
// setting this back to false hides the paywall, price lookup and Restore Purchases.
export const PAYWALL_ENABLED = true;
