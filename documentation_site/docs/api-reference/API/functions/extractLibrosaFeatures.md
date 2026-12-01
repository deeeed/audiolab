[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / extractLibrosaFeatures

# Function: extractLibrosaFeatures()

## Call Signature

> **extractLibrosaFeatures**(`options`): `Promise`\<[`LibrosaFeatures`](../interfaces/LibrosaFeatures.md)\<`"none"`\>\>

Defined in: [src/AudioAnalysis/extractLibrosaFeatures.ts:79](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/extractLibrosaFeatures.ts#L79)

Computes librosa-compatible audio features on device, as frame means
(`aggregate: 'mean'`, default) or per frame (`aggregate: 'none'`).

Uses the same C++ implementation on all platforms (native on iOS/Android,
WASM on web). Results match librosa 0.11 to float precision; see
cpp/tests/librosa_parity_test.cpp. At most [MAX\_DURATION\_MS](../variables/MAX_DURATION_MS.md) of audio
is analysed per call. Web accepts PCM/float WAV input only and runs in a
Web Worker with the WASM build embedded (no network fetch).

### Parameters

#### options

[`ExtractLibrosaFeaturesOptions`](../type-aliases/ExtractLibrosaFeaturesOptions.md)\<`"none"`\>

### Returns

`Promise`\<[`LibrosaFeatures`](../interfaces/LibrosaFeatures.md)\<`"none"`\>\>

## Call Signature

> **extractLibrosaFeatures**(`options`): `Promise`\<[`LibrosaFeatures`](../interfaces/LibrosaFeatures.md)\<`"mean"`\>\>

Defined in: [src/AudioAnalysis/extractLibrosaFeatures.ts:82](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/extractLibrosaFeatures.ts#L82)

Computes librosa-compatible audio features on device, as frame means
(`aggregate: 'mean'`, default) or per frame (`aggregate: 'none'`).

Uses the same C++ implementation on all platforms (native on iOS/Android,
WASM on web). Results match librosa 0.11 to float precision; see
cpp/tests/librosa_parity_test.cpp. At most [MAX\_DURATION\_MS](../variables/MAX_DURATION_MS.md) of audio
is analysed per call. Web accepts PCM/float WAV input only and runs in a
Web Worker with the WASM build embedded (no network fetch).

### Parameters

#### options

[`ExtractLibrosaFeaturesOptions`](../type-aliases/ExtractLibrosaFeaturesOptions.md)\<`"mean"`\>

### Returns

`Promise`\<[`LibrosaFeatures`](../interfaces/LibrosaFeatures.md)\<`"mean"`\>\>

## Call Signature

> **extractLibrosaFeatures**(`options`): `Promise`\<[`LibrosaFeatures`](../interfaces/LibrosaFeatures.md)\<[`LibrosaAggregate`](../type-aliases/LibrosaAggregate.md)\>\>

Defined in: [src/AudioAnalysis/extractLibrosaFeatures.ts:85](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/extractLibrosaFeatures.ts#L85)

Computes librosa-compatible audio features on device, as frame means
(`aggregate: 'mean'`, default) or per frame (`aggregate: 'none'`).

Uses the same C++ implementation on all platforms (native on iOS/Android,
WASM on web). Results match librosa 0.11 to float precision; see
cpp/tests/librosa_parity_test.cpp. At most [MAX\_DURATION\_MS](../variables/MAX_DURATION_MS.md) of audio
is analysed per call. Web accepts PCM/float WAV input only and runs in a
Web Worker with the WASM build embedded (no network fetch).

### Parameters

#### options

[`ExtractLibrosaFeaturesOptions`](../type-aliases/ExtractLibrosaFeaturesOptions.md)\<[`LibrosaAggregate`](../type-aliases/LibrosaAggregate.md)\>

### Returns

`Promise`\<[`LibrosaFeatures`](../interfaces/LibrosaFeatures.md)\<[`LibrosaAggregate`](../type-aliases/LibrosaAggregate.md)\>\>
