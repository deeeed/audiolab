[**@siteed/audio-studio**](../README.md)

***

[@siteed/audio-studio](../README.md) / AudioAnalysis

# Interface: AudioAnalysis

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:114

Represents the complete data from the audio analysis.

## Properties

### amplitudeRange

> **amplitudeRange**: `object`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:136

#### max

> **max**: `number`

#### min

> **min**: `number`

***

### bitDepth

> **bitDepth**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:131

Bit depth used for audio analysis processing.

**Important**: This represents the internal processing bit depth, which may differ
from the recording bit depth. Audio is typically converted to 32-bit float for
analysis to ensure precision in calculations, regardless of the original recording format.

Platform behavior:
- iOS: Always 32 (float processing)
- Android: Always 32 (float processing)
- Web: Always 32 (Web Audio API standard)

The actual recorded file will maintain the requested bit depth (8, 16, or 32).

***

### dataPoints

> **dataPoints**: [`DataPoint`](DataPoint.md)[]

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:135

***

### durationMs

> **durationMs**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:116

***

### extractionTimeMs

> **extractionTimeMs**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:144

***

### numberOfChannels

> **numberOfChannels**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:133

***

### rmsRange

> **rmsRange**: `object`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:140

#### max

> **max**: `number`

#### min

> **min**: `number`

***

### sampleRate

> **sampleRate**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:134

***

### samples

> **samples**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:132

***

### segmentDurationMs

> **segmentDurationMs**: `number`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:115

***

### speechAnalysis?

> `optional` **speechAnalysis?**: `object`

Defined in: src/AudioAnalysis/AudioAnalysis.types.ts:146

#### speakerChanges

> **speakerChanges**: `object`[]
