[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / AudioDeviceManager

# Class: AudioDeviceManager

Defined in: [src/AudioDeviceManager.ts:79](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioDeviceManager.ts#L79)

Class that provides a cross-platform API for managing audio input devices

EVENT API SPECIFICATION:
========================

Device Events (deviceChangedEvent):
```
{
  type: "deviceConnected" | "deviceDisconnected",
  deviceId: string
}
```

Recording Interruption Events (recordingInterruptedEvent):
```
{
  reason: "userPaused" | "userResumed" | "audioFocusLoss" | "audioFocusGain" |
          "deviceChanged" | "deviceFallback" | "deviceSwitchFailed" | "phoneCall" |
          "phoneCallEnded",
  isPaused: boolean,
  timestamp: number
}
```

NOTE: Device events use "type" field, interruption events use "reason" field.
This is intentional to distinguish between different event categories.

## Constructors

### Constructor

> **new AudioDeviceManager**(`options?`): `AudioDeviceManager`

Defined in: [src/AudioDeviceManager.ts:97](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioDeviceManager.ts#L97)

#### Parameters

##### options?

###### logger?

[`ConsoleLike`](../type-aliases/ConsoleLike.md)

#### Returns

`AudioDeviceManager`

## Methods

### addDeviceChangeListener()

> **addDeviceChangeListener**(`listener`): () => `void`

Defined in: [src/AudioDeviceManager.ts:335](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioDeviceManager.ts#L335)

Register a listener for device changes

#### Parameters

##### listener

(`devices`) => `void`

Function to call when devices change (receives AudioDevice[])

#### Returns

Function to remove the listener

() => `void`

***

### cleanup()

> **cleanup**(): `void`

Defined in: [src/AudioDeviceManager.ts:449](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioDeviceManager.ts#L449)

Clean up timeouts and listeners (useful for testing or cleanup)

#### Returns

`void`

***

### forceRefreshDevices()

> **forceRefreshDevices**(): `Promise`\<[`AudioDevice`](../interfaces/AudioDevice.md)[]\>

Defined in: [src/AudioDeviceManager.ts:476](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioDeviceManager.ts#L476)

Force refresh devices without debouncing (for device events)

#### Returns

`Promise`\<[`AudioDevice`](../interfaces/AudioDevice.md)[]\>

Promise resolving to the updated device list (AudioDevice[])

***

### getAvailableDevices()

> **getAvailableDevices**(`options?`): `Promise`\<[`AudioDevice`](../interfaces/AudioDevice.md)[]\>

Defined in: [src/AudioDeviceManager.ts:209](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioDeviceManager.ts#L209)

Get all available audio input devices

#### Parameters

##### options?

Optional settings to force refresh the device list. Can include a refresh flag.

###### refresh?

`boolean`

#### Returns

`Promise`\<[`AudioDevice`](../interfaces/AudioDevice.md)[]\>

Promise resolving to an array of audio devices conforming to AudioDevice interface

***

### getCurrentDevice()

> **getCurrentDevice**(): `Promise`\<[`AudioDevice`](../interfaces/AudioDevice.md) \| `null`\>

Defined in: [src/AudioDeviceManager.ts:239](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioDeviceManager.ts#L239)

Get the currently selected audio input device

#### Returns

`Promise`\<[`AudioDevice`](../interfaces/AudioDevice.md) \| `null`\>

Promise resolving to the current device (conforming to AudioDevice) or null

***

### getLogger()

> **getLogger**(): [`ConsoleLike`](../type-aliases/ConsoleLike.md) \| `undefined`

Defined in: [src/AudioDeviceManager.ts:200](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioDeviceManager.ts#L200)

Get the current logger instance

#### Returns

[`ConsoleLike`](../type-aliases/ConsoleLike.md) \| `undefined`

The logger instance or undefined if not set

***

### getRawDevices()

> **getRawDevices**(): [`AudioDevice`](../interfaces/AudioDevice.md)[]

Defined in: [src/AudioDeviceManager.ts:434](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioDeviceManager.ts#L434)

Get the raw device list (including temporarily disconnected devices)

#### Returns

[`AudioDevice`](../interfaces/AudioDevice.md)[]

Array of all available devices from native layer

***

### getTemporarilyDisconnectedDeviceIds()

> **getTemporarilyDisconnectedDeviceIds**(): `ReadonlySet`\<`string`\>

Defined in: [src/AudioDeviceManager.ts:442](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioDeviceManager.ts#L442)

Get the IDs of temporarily disconnected devices

#### Returns

`ReadonlySet`\<`string`\>

Set of device IDs that are temporarily hidden from UI

***

### initializeDeviceDetection()

> **initializeDeviceDetection**(): `void`

Defined in: [src/AudioDeviceManager.ts:178](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioDeviceManager.ts#L178)

Initialize or reinitialize device detection
Useful for restarting device detection if initial setup failed

#### Returns

`void`

***

### initWithLogger()

> **initWithLogger**(`logger`): `AudioDeviceManager`

Defined in: [src/AudioDeviceManager.ts:161](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioDeviceManager.ts#L161)

Initialize the device manager with a logger

#### Parameters

##### logger

[`ConsoleLike`](../type-aliases/ConsoleLike.md)

A logger instance that implements the ConsoleLike interface

#### Returns

`AudioDeviceManager`

The manager instance for chaining

***

### markDeviceAsDisconnected()

> **markDeviceAsDisconnected**(`deviceId`, `notify?`): `void`

Defined in: [src/AudioDeviceManager.ts:356](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioDeviceManager.ts#L356)

Mark a device as temporarily disconnected (for UI filtering)

#### Parameters

##### deviceId

`string`

The ID of the device that was disconnected

##### notify?

`boolean` = `true`

Whether to notify listeners immediately (default: true)

#### Returns

`void`

***

### markDeviceAsReconnected()

> **markDeviceAsReconnected**(`deviceId`): `void`

Defined in: [src/AudioDeviceManager.ts:393](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioDeviceManager.ts#L393)

Mark a device as reconnected (remove from disconnected set)

#### Parameters

##### deviceId

`string`

The ID of the device that was reconnected

#### Returns

`void`

***

### notifyListeners()

> **notifyListeners**(): `void`

Defined in: [src/AudioDeviceManager.ts:779](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioDeviceManager.ts#L779)

Notify all registered listeners about device changes.

#### Returns

`void`

***

### refreshDevices()

> **refreshDevices**(): `Promise`\<[`AudioDevice`](../interfaces/AudioDevice.md)[]\>

Defined in: [src/AudioDeviceManager.ts:501](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioDeviceManager.ts#L501)

Refresh the list of available devices with debouncing and notify listeners.

#### Returns

`Promise`\<[`AudioDevice`](../interfaces/AudioDevice.md)[]\>

Promise resolving to the updated device list (AudioDevice[])

***

### resetToDefaultDevice()

> **resetToDefaultDevice**(): `Promise`\<`boolean`\>

Defined in: [src/AudioDeviceManager.ts:308](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioDeviceManager.ts#L308)

Reset to the default audio input device

#### Returns

`Promise`\<`boolean`\>

Promise resolving to a boolean indicating success

***

### selectDevice()

> **selectDevice**(`deviceId`): `Promise`\<`boolean`\>

Defined in: [src/AudioDeviceManager.ts:273](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioDeviceManager.ts#L273)

Select a specific audio input device for recording

#### Parameters

##### deviceId

`string`

The ID of the device to select

#### Returns

`Promise`\<`boolean`\>

Promise resolving to a boolean indicating success

***

### setLogger()

> **setLogger**(`logger`): `void`

Defined in: [src/AudioDeviceManager.ts:170](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioDeviceManager.ts#L170)

Set the logger instance

#### Parameters

##### logger

[`ConsoleLike`](../type-aliases/ConsoleLike.md)

A logger instance that implements the ConsoleLike interface

#### Returns

`void`
