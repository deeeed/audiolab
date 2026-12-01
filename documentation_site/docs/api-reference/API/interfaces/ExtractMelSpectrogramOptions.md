[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / ExtractMelSpectrogramOptions

# Interface: ExtractMelSpectrogramOptions

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:276](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L276)

**`Experimental`**

Options for mel-spectrogram extraction

 Available on iOS, Android and web. The API may change in future versions.

## Properties

### arrayBuffer?

> `optional` **arrayBuffer?**: `ArrayBuffer`

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:278](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L278)

**`Experimental`**

***

### decodingOptions?

> `optional` **decodingOptions?**: [`DecodingConfig`](DecodingConfig.md)

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:287](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L287)

**`Experimental`**

***

### endTimeMs?

> `optional` **endTimeMs?**: `number`

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:291](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L291)

**`Experimental`**

Optional end time in ms. Clamped so that the range does not exceed MAX_DURATION_MS (30 s).

***

### fileUri?

> `optional` **fileUri?**: `string`

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:277](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L277)

**`Experimental`**

***

### fMax?

> `optional` **fMax?**: `number`

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:283](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L283)

**`Experimental`**

***

### fMin?

> `optional` **fMin?**: `number`

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:282](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L282)

**`Experimental`**

***

### hopLengthMs

> **hopLengthMs**: `number`

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:280](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L280)

**`Experimental`**

***

### logger?

> `optional` **logger?**: [`ConsoleLike`](../type-aliases/ConsoleLike.md)

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:292](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L292)

**`Experimental`**

***

### logScale?

> `optional` **logScale?**: `boolean`

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:286](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L286)

**`Experimental`**

***

### nMels

> **nMels**: `number`

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:281](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L281)

**`Experimental`**

***

### normalize?

> `optional` **normalize?**: `boolean`

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:285](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L285)

**`Experimental`**

***

### startTimeMs?

> `optional` **startTimeMs?**: `number`

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:289](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L289)

**`Experimental`**

Optional start time in ms. If neither startTimeMs nor endTimeMs is set, defaults to 0.

***

### windowSizeMs

> **windowSizeMs**: `number`

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:279](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L279)

**`Experimental`**

***

### windowType?

> `optional` **windowType?**: `"hann"` \| `"hamming"`

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:284](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L284)

**`Experimental`**
