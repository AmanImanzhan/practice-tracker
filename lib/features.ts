import { Platform } from 'react-native';

// On for iOS since 1.1 — purchases go through StoreKit and are verified server-side by
// the verify-purchase Edge Function. Was off in 1.0 (paid-apps agreement not active yet).
// Off on Android until Google Play Billing and its server-side verification exist:
// every month stays open, and the price lookup, Restore Purchases and the store calls
// for unfinished purchases are skipped entirely.
export const PAYWALL_ENABLED = Platform.OS === 'ios';

// Sign in with Apple is only offered on iOS — the native module has no Android support.
export const APPLE_SIGN_IN_AVAILABLE = Platform.OS === 'ios';
