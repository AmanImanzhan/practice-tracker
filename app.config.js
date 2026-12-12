// EAS Build sets EAS_BUILD_PROFILE to the name of the profile being built (e.g.
// "development", "preview", "production") — missing locally (e.g. `expo start`),
// where there's no push entitlement concern either way.
const isDevelopmentBuild = process.env.EAS_BUILD_PROFILE === 'development';

export default {
  expo: {
    name: 'Practice Tracker',
    slug: 'practice-tracker',
    owner: 'aman_daurenovich',
    scheme: 'practicetracker',
    version: '1.1.0',
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'light',
    ios: {
      supportsTablet: false,
      bundleIdentifier: 'com.amanimanzhan.practicetracker',
      usesAppleSignIn: true,
      infoPlist: {
        ITSAppUsesNonExemptEncryption: false,
      },
      entitlements: {
        'aps-environment': isDevelopmentBuild ? 'development' : 'production',
      },
    },
    android: {
      package: 'com.amanimanzhan.practicetracker',
      // versionCode is managed by EAS (appVersionSource: remote) — don't set it here.
      adaptiveIcon: {
        // assets/icon.png scaled into the adaptive-icon safe zone; the background is the
        // dark blue of the icon's own edges.
        foregroundImage: './assets/android-icon-foreground.png',
        backgroundColor: '#00286A',
      },
      predictiveBackGestureEnabled: false,
      // Only these instead of Expo's template defaults. Permissions that native libraries
      // need (INTERNET, POST_NOTIFICATIONS, RECEIVE_BOOT_COMPLETED, MODIFY_AUDIO_SETTINGS,
      // BILLING) come from their own manifests. VIBRATE: notification vibration on older
      // Android versions (before notification channels) requires it.
      permissions: ['android.permission.VIBRATE'],
      // Removed from the final manifest even if a library or the template adds them:
      // the app never records audio, reads shared storage, draws over other apps or
      // uses the advertising ID.
      blockedPermissions: [
        'android.permission.RECORD_AUDIO',
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.READ_MEDIA_IMAGES',
        'android.permission.READ_MEDIA_VIDEO',
        'android.permission.READ_MEDIA_AUDIO',
        'android.permission.SYSTEM_ALERT_WINDOW',
        'android.permission.CAMERA',
        'android.permission.ACCESS_COARSE_LOCATION',
        'android.permission.ACCESS_FINE_LOCATION',
        'android.permission.SCHEDULE_EXACT_ALARM',
        'android.permission.USE_EXACT_ALARM',
        'com.google.android.gms.permission.AD_ID',
      ],
    },
    plugins: [
      'expo-secure-store',
      [
        '@react-native-google-signin/google-signin',
        {
          iosUrlScheme: 'com.googleusercontent.apps.31004094033-9t36b5hs4f0650rvccaoiknjefjbl5ao',
        },
      ],
      'expo-sharing',
      'expo-iap',
      // Android only in effect: the white status-bar icon and its accent colour for local
      // notifications. On iOS this plugin only sets aps-environment when it's missing —
      // it's set explicitly in ios.entitlements above, so the iOS build is unchanged.
      [
        'expo-notifications',
        {
          icon: './assets/notification-icon.png',
          color: '#00286A',
        },
      ],
      // Playback of short bundled sound effects only: no recording, no background audio.
      // Without these options the plugin would add the iOS "audio" background mode and a
      // microphone usage string (and RECORD_AUDIO on Android) that the app doesn't need.
      [
        'expo-audio',
        {
          microphonePermission: false,
          recordAudioAndroid: false,
          enableBackgroundPlayback: false,
          enableBackgroundRecording: false,
        },
      ],
    ],
    extra: {
      eas: {
        projectId: '29f9e9ee-fd41-49e6-99db-4ce94fc2f604',
      },
    },
  },
};
