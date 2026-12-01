[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / ExtractLibrosaFeaturesOptions

# Type Alias: ExtractLibrosaFeaturesOptions\<A\>

> **ExtractLibrosaFeaturesOptions**\<`A`\> = `ExtractLibrosaFeaturesBaseOptions` & `A` *extends* `"none"` ? `object` : `object`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:353

`aggregate: 'mean'` (default) returns one value per bin (`np.mean(X, axis=1)`);
`aggregate: 'none'` returns every frame (`X.T`, `[frame][bin]`) and must be
passed explicitly so the result type always matches the runtime shape.

## Type Parameters

### A

`A` *extends* [`LibrosaAggregate`](LibrosaAggregate.md) = `"mean"`
