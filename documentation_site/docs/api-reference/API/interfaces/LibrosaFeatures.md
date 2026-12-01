[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / LibrosaFeatures

# Interface: LibrosaFeatures\<A\>

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:363](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L363)

librosa-compatible features returned by [extractLibrosaFeatures](../functions/extractLibrosaFeatures.md).

## Type Parameters

### A

`A` *extends* [`LibrosaAggregate`](../type-aliases/LibrosaAggregate.md) = `"mean"`

## Properties

### chromaStft?

> `optional` **chromaStft?**: [`LibrosaFeatureValue`](../type-aliases/LibrosaFeatureValue.md)\<`A`\>

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:370](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L370)

***

### durationMs

> **durationMs**: `number`

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:367](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L367)

***

### melSpectrogram?

> `optional` **melSpectrogram?**: [`LibrosaFeatureValue`](../type-aliases/LibrosaFeatureValue.md)\<`A`\>

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:369](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L369)

***

### mfcc?

> `optional` **mfcc?**: [`LibrosaFeatureValue`](../type-aliases/LibrosaFeatureValue.md)\<`A`\>

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:368](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L368)

***

### numFrames

> **numFrames**: `number`

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:366](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L366)

Number of STFT frames in the analysed audio.

***

### sampleRate

> **sampleRate**: `number`

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:364](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L364)

***

### spectralContrast?

> `optional` **spectralContrast?**: [`LibrosaFeatureValue`](../type-aliases/LibrosaFeatureValue.md)\<`A`\>

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:371](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L371)

***

### tonnetz?

> `optional` **tonnetz?**: [`LibrosaFeatureValue`](../type-aliases/LibrosaFeatureValue.md)\<`A`\>

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:372](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L372)
