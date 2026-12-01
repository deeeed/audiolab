[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / PreviewBarsOptions

# Interface: PreviewBarsOptions

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:216

Options for extracting compact waveform preview bars for UI rendering.

## Extends

- [`AudioRangeOptions`](AudioRangeOptions.md)

## Properties

### decodingOptions?

> `optional` **decodingOptions?**: [`DecodingConfig`](DecodingConfig.md)

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:227

Optional configuration for decoding the audio file.

***

### endTimeMs?

> `optional` **endTimeMs?**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:165

End time in milliseconds

#### Inherited from

[`AudioRangeOptions`](AudioRangeOptions.md).[`endTimeMs`](AudioRangeOptions.md#endtimems)

***

### fileUri

> **fileUri**: `string`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:218

URI of the audio file to analyze

***

### logger?

> `optional` **logger?**: [`ConsoleLike`](../type-aliases/ConsoleLike.md)

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:225

Optional logger for debugging.

***

### numberOfBars?

> `optional` **numberOfBars?**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:223

Total number of bars to generate for the preview.

#### Default

```ts
100
```

***

### onBarReady?

> `optional` **onBarReady?**: (`bar`, `index`, `total`) => `void`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:232

Optional callback fired once per compact bar after extraction resolves.
Native progressive streaming is not implied by this callback.

#### Parameters

##### bar

[`PreviewBar`](PreviewBar.md)

##### index

`number`

##### total

`number`

#### Returns

`void`

***

### startTimeMs?

> `optional` **startTimeMs?**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:163

Start time in milliseconds

#### Inherited from

[`AudioRangeOptions`](AudioRangeOptions.md).[`startTimeMs`](AudioRangeOptions.md#starttimems)
