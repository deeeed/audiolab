[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / PreviewBarsResult

# Interface: PreviewBarsResult

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:191

Compact preview-bars result for UI waveform rendering.
Unlike `AudioAnalysis`, this intentionally omits full `DataPoint` feature data.

## Properties

### amplitudeRange

> **amplitudeRange**: `object`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:202

#### max

> **max**: `number`

#### min

> **min**: `number`

***

### barDurationMs

> **barDurationMs**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:201

Approximate duration represented by each bar.

***

### bars

> **bars**: [`PreviewBar`](PreviewBar.md)[]

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:192

***

### bitDepth

> **bitDepth**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:196

***

### durationMs

> **durationMs**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:193

***

### extractionTimeMs

> **extractionTimeMs**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:210

***

### numberOfChannels

> **numberOfChannels**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:195

***

### requestedNumberOfBars

> **requestedNumberOfBars**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:199

Requested bar count before native/platform clamping.

***

### rmsRange

> **rmsRange**: `object`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:206

#### max

> **max**: `number`

#### min

> **min**: `number`

***

### sampleRate

> **sampleRate**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:194

***

### samples

> **samples**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:197
