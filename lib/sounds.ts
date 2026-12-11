// Safe wrapper around expo-audio for the timer's sound effects — the only file in the
// app allowed to import it. Same approach as lib/notifications.ts: expo-audio is loaded
// with a dynamic import, so a build made before the native module was added just stays
// silent instead of crashing, and nothing exported here ever throws or rejects.
// A sound that fails to load or play is skipped with a console.warn — never an alert,
// and never awaited by the caller, so it can't delay a button press.
//
// Audio session: 'mixWithOthers' keeps the user's music or metronome playing, and
// playsInSilentMode: false makes the iPhone's silent switch mute these sounds (iOS
// "ambient" behavior). No background playback — the app's config plugin entry for
// expo-audio disables the background audio mode and the microphone permission.

import type { AudioPlayer } from 'expo-audio';
import { useSoundSettingsStore } from '../store/soundSettingsStore';

type Players = { tap: AudioPlayer; done: AudioPlayer };

let playersPromise: Promise<Players | null> | null = null;
let playersReady = false;

function loadPlayers(): Promise<Players | null> {
  if (!playersPromise) {
    playersPromise = (async () => {
      try {
        const audio = await import('expo-audio');
        if (typeof audio.createAudioPlayer !== 'function' || typeof audio.setAudioModeAsync !== 'function') {
          console.warn('expo-audio is missing expected exports — native module likely not linked into this build yet.');
          return null;
        }
        try {
          await audio.setAudioModeAsync({
            playsInSilentMode: false,
            interruptionMode: 'mixWithOthers',
            shouldPlayInBackground: false,
          });
        } catch (error) {
          // Still worth trying to play with the system defaults.
          console.warn('expo-audio.setAudioModeAsync failed:', error);
        }
        const players = {
          tap: audio.createAudioPlayer(require('../assets/sounds/tap.wav')),
          done: audio.createAudioPlayer(require('../assets/sounds/done.wav')),
        };
        playersReady = true;
        return players;
      } catch (error) {
        console.warn('expo-audio could not be loaded (native module likely not linked into this build yet):', error);
        return null;
      }
    })();
  }
  return playersPromise;
}

/** Loads the sounds ahead of time so the first tap isn't late. Safe to call repeatedly;
 *  the players live for the rest of the app session (two tiny files). */
export function preloadSounds(): void {
  void loadPlayers();
}

function play(name: keyof Players): void {
  if (!useSoundSettingsStore.getState().soundsEnabled) return;
  loadPlayers()
    .then((players) => {
      if (!players) return;
      const player = players[name];
      // Rewind first: after one play the player sits at the end of the file.
      player.seekTo(0).catch((error) => console.warn(`Could not rewind the "${name}" sound:`, error));
      player.play();
    })
    .catch((error) => {
      console.warn(`Could not play the "${name}" sound:`, error);
    });
}

/** Soft click for the timer / stopwatch control buttons. */
export function playTap(): void {
  try {
    play('tap');
  } catch (error) {
    console.warn('Could not play the "tap" sound:', error);
  }
}

/** Short chime for a countdown reaching zero while the app is open. */
export function playDone(): void {
  try {
    play('done');
  } catch (error) {
    console.warn('Could not play the "done" sound:', error);
  }
}

/** Whether the in-app chime can actually play: Sounds is on and expo-audio loaded.
 *  Lets the notification handler skip the timer alert's own sound while the app is open
 *  (so it isn't heard on top of the chime) — but only when the chime replaces it; with
 *  Sounds off, or on a build without expo-audio, the notification sound still plays. */
export function inAppSoundsEnabled(): boolean {
  return playersReady && useSoundSettingsStore.getState().soundsEnabled;
}
