[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / ExtractLibrosaFeaturesOptions

# Type Alias: ExtractLibrosaFeaturesOptions\<A\>

> **ExtractLibrosaFeaturesOptions**\<`A`\> = `ExtractLibrosaFeaturesBaseOptions` & `A` *extends* `"none"` ? `object` : `object`

Defined in: [src/AudioAnalysis/AudioAnalysis.types.ts:353](https://github.com/deeeed/audiolab/blob/%40siteed%2Faudio-studio%404.0.0/packages/audio-studio/src/AudioAnalysis/AudioAnalysis.types.ts#L353)

`aggregate: 'mean'` (default) returns one value per bin (`np.mean(X, axis=1)`);
`aggregate: 'none'` returns every frame (`X.T`, `[frame][bin]`) and must be
passed explicitly so the result type always matches the runtime shape.

## Type Parameters

### A

`A` *extends* [`LibrosaAggregate`](LibrosaAggregate.md) = `"mean"`
