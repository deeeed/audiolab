---
id: installation
title: Installation
sidebar_label: Installation
---

# Installation

> ## ⚠️ Important: Bare Workflow Required
>
> **`@siteed/audio-studio` requires using an ejected Expo project (bare workflow).**
>
> This library **will not work** in the managed Expo workflow. You must run `yarn expo prebuild`
> to eject from the managed workflow before using this library.
>
> While the expo plugin configures permissions and native modules, the actual functionality
> requires direct access to native code that is only available in the bare workflow.

## Requirements

`@siteed/audio-studio` 4.x requires:

- **Expo SDK 58**
- **React Native 0.88**

On an older SDK, stay on 3.x: `yarn add @siteed/audio-studio@^3`. When you upgrade, read the [3.x to 4.0 migration guide](https://github.com/deeeed/audiolab/blob/main/MIGRATION.md) first.

## Installing the library

To install `@siteed/audio-studio`, add it to your project:

```bash
yarn add @siteed/audio-studio
```

## Configuring with app.json

To ensure `@siteed/audio-studio` works correctly with Expo, you must add it as a plugin in your app.json configuration file. You can add it with default configuration or customize its behavior using options:

### Basic Configuration

```json
{
    "expo": {
        "plugins": ["@siteed/audio-studio"]
    }
}
```

### Advanced Configuration

You can customize the plugin's behavior by providing options:

```json
{
    "expo": {
        "plugins": [
            [
                "@siteed/audio-studio",
                {
                    "enablePhoneStateHandling": true,
                    "enableNotifications": true,
                    "enableBackgroundAudio": true,
                    "enableDeviceDetection": true,
                    "iosBackgroundModes": {
                        "useVoIP": false,
                        "useAudio": false,
                        "useProcessing": false,
                        "useLocation": false,
                        "useExternalAccessory": false
                    },
                    "iosConfig": {
                        "allowBackgroundAudioControls": false,
                        "backgroundProcessingTitle": "Audio Recording",
                        "microphoneUsageDescription": "Custom microphone usage message",
                        "notificationUsageDescription": "Custom notification usage message"
                    }
                }
            ]
        ]
    }
}
```

### Configuration Options

#### Core Options
- **enablePhoneStateHandling** (default: `true`): 
  - Controls whether the app handles phone state changes (calls, etc.)
  - When enabled (default):
    - Adds telephony capabilities on iOS
    - Adds READ_PHONE_STATE permission on Android
    - Automatically pauses/resumes recording during phone calls
    - Maintains backward compatibility with previous versions
  - When disabled:
    - No phone state permissions are requested
    - Recording continues during phone calls
    - Can be used to improve privacy by not requesting phone state permissions

- **enableNotifications** (default: `true`):
  - Enables recording notifications and controls
  - Adds notification permissions on iOS
  - Adds POST_NOTIFICATIONS permission on Android

- **enableBackgroundAudio** (default: `true`):
  - Enables background audio recording capabilities
  - Adds FOREGROUND_SERVICE and FOREGROUND_SERVICE_MICROPHONE permissions on Android
  - When disabled, the app won't check for FOREGROUND_SERVICE_MICROPHONE permission at runtime,
    allowing foreground-only recording on Android 14+ without requiring this permission
  - Note: FOREGROUND_SERVICE_MICROPHONE permission is only required on Android 14 (API level 34) 
    and higher when performing background recording
  - Important: If your app uses FOREGROUND_SERVICE for other purposes (GPS tracking, uploads, etc.),
    but you want foreground-only recording, you should still set enableBackgroundAudio to false.
    The module determines whether background audio is enabled based on the presence of
    FOREGROUND_SERVICE_MICROPHONE permission, not FOREGROUND_SERVICE permission.

- **enableDeviceDetection** (default: `true`):
  - Enables automatic detection of audio device connections/disconnections (Bluetooth, USB, wired headsets)
  - Adds BLUETOOTH, BLUETOOTH_CONNECT, and USB_PERMISSION permissions on Android
  - When enabled (default):
    - Automatic device list refresh when devices are connected/disconnected
    - Real-time device change events for UI updates
    - Support for Bluetooth audio devices, USB audio interfaces, and wired headsets
  - When disabled:
    - No Bluetooth or USB permissions are requested
    - Device list must be manually refreshed to detect changes
    - Reduces app permissions for privacy-conscious users
    - Recommended for apps that only use built-in microphone

#### iOS Background Modes
- **iosBackgroundModes**:
  - `useVoIP` (default: `false`): Enable VoIP background mode
  - `useAudio` (default: `false`): Enable audio background mode (Note: This is primarily for audio playback, not recording)
  - `useProcessing` (default: `false`): Enable background processing mode (Required for background recording)
  - `useLocation` (default: `false`): Enable location updates in background
  - `useExternalAccessory` (default: `false`): Enable external audio accessories

#### iOS Specific Configuration
- **iosConfig**:
  - `allowBackgroundAudioControls` (default: `false`): Show audio controls in control center and enables remote-notification background mode
  - `backgroundProcessingTitle` (default: `undefined`): Description for background processing
  - `microphoneUsageDescription` (default: `"Allow $(PRODUCT_NAME) to access your microphone"`): Custom message for microphone permission dialog
  - `notificationUsageDescription` (default: `"Show recording notifications and controls"`): Custom message for notification permission dialog

### iOS Configuration Details

When configuring for iOS, note the following important details:

1. For background audio recording, you should enable `useProcessing: true` in the `iosBackgroundModes` section. The plugin will warn you if you enable `useAudio` without `useProcessing`.

2. The `microphoneUsageDescription` and `notificationUsageDescription` options allow you to customize the permission request messages shown to users.

3. If you enable `allowBackgroundAudioControls`, the plugin will add the `remote-notification` background mode to support audio controls in the iOS control center.

### Android Manifest Permissions

The plugin automatically adds the following permissions to your Android manifest:
```xml
<!-- Base Permissions (Always Added) -->
<uses-permission android:name="android.permission.RECORD_AUDIO" />
<uses-permission android:name="android.permission.WAKE_LOCK" />

<!-- Optional Permissions (Based on Configuration) -->
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
<uses-permission android:name="android.permission.READ_PHONE_STATE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE" />

<!-- Device Detection Permissions (Added when enableDeviceDetection: true) -->
<uses-permission android:name="android.permission.BLUETOOTH" />
<uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
<uses-permission android:name="android.permission.USB_PERMISSION" />
```

### Android Service Components

The plugin also adds necessary service components to your Android manifest:
```xml
<!-- Recording Action Receiver -->
<receiver
    android:name=".RecordingActionReceiver"
    android:exported="false">
    <intent-filter>
        <action android:name="PAUSE_RECORDING" />
        <action android:name="RESUME_RECORDING" />
        <action android:name="STOP_RECORDING" />
    </intent-filter>
</receiver>

<!-- Audio Recording Service -->
<service
    android:name=".AudioRecordingService"
    android:enabled="true"
    android:exported="false"
    android:foregroundServiceType="microphone" />
```

Make sure to run `yarn expo prebuild` after modifying the plugin configuration in your app.json file.

## Requesting Permissions

To request microphone permissions in your Expo project, you can use the following method:

```tsx
import {
    AudioStudioModule,
} from '@siteed/audio-studio'

const requestPermissions = async () => {
    const { granted } =
        await AudioStudioModule.requestPermissionsAsync()
    if (granted) {
        console.log('Microphone permissions granted')
    } else {
        console.log('Microphone permissions denied')
    }
}

requestPermissions();
```

Note that the plugin automatically configures the necessary permissions in your app's configuration, but you still need to request them at runtime using the `requestPermissionsAsync()` method.