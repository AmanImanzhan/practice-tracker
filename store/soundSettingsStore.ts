import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';

// Device-local on purpose: profiles in Supabase has strict per-column grants, and a
// sound preference doesn't need to follow the account to another device. Stored with
// expo-secure-store only because it's already a dependency — the value isn't secret.
const STORAGE_KEY = 'practice_tracker_sounds_enabled';

interface SoundSettingsState {
  /** Timer and stopwatch sounds (button taps and the countdown-finished chime). On by default. */
  soundsEnabled: boolean;
  setSoundsEnabled: (enabled: boolean) => void;
}

export const useSoundSettingsStore = create<SoundSettingsState>((set) => ({
  soundsEnabled: true,
  setSoundsEnabled: (enabled) => {
    set({ soundsEnabled: enabled });
    SecureStore.setItemAsync(STORAGE_KEY, enabled ? '1' : '0').catch((error) => {
      console.warn('Could not save the Sounds setting:', error);
    });
  },
}));

// Read the saved value once, as soon as anything imports this store. Until it arrives
// the default (on) applies — a missing or unreadable value also just means "on".
SecureStore.getItemAsync(STORAGE_KEY)
  .then((value) => {
    if (value === '0') useSoundSettingsStore.setState({ soundsEnabled: false });
  })
  .catch((error) => {
    console.warn('Could not read the Sounds setting:', error);
  });
