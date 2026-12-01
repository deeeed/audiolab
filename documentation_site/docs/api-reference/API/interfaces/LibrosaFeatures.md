[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / LibrosaFeatures

# Interface: LibrosaFeatures\<A\>

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:363

librosa-compatible features returned by [extractLibrosaFeatures](../functions/extractLibrosaFeatures.md).

## Type Parameters

### A

`A` *extends* [`LibrosaAggregate`](../type-aliases/LibrosaAggregate.md) = `"mean"`

## Properties

### chromaStft?

> `optional` **chromaStft?**: [`LibrosaFeatureValue`](../type-aliases/LibrosaFeatureValue.md)\<`A`\>

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:370

***

### durationMs

> **durationMs**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:367

***

### melSpectrogram?

> `optional` **melSpectrogram?**: [`LibrosaFeatureValue`](../type-aliases/LibrosaFeatureValue.md)\<`A`\>

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:369

***

### mfcc?

> `optional` **mfcc?**: [`LibrosaFeatureValue`](../type-aliases/LibrosaFeatureValue.md)\<`A`\>

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:368

***

### numFrames

> **numFrames**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:366

Number of STFT frames in the analysed audio.

***

### sampleRate

> **sampleRate**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:364

***

### spectralContrast?

> `optional` **spectralContrast?**: [`LibrosaFeatureValue`](../type-aliases/LibrosaFeatureValue.md)\<`A`\>

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:371

***

### tonnetz?

> `optional` **tonnetz?**: [`LibrosaFeatureValue`](../type-aliases/LibrosaFeatureValue.md)\<`A`\>

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:372
