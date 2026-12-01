---
id: extract-mel-spectrogram
title: extractMelSpectrogram
sidebar_label: extractMelSpectrogram
---

# extractMelSpectrogram

The `extractMelSpectrogram` function generates a mel spectrogram from an audio file. Mel spectrograms are frequency-domain representations of audio that are particularly useful for machine learning applications and audio visualization.

## Syntax

```typescript
async function extractMelSpectrogram(options: ExtractMelSpectrogramOptions): Promise<MelSpectrogram>
```

This API is experimental. It runs on iOS, Android and web; all three use the same C++ implementation (native on iOS and Android, WASM on web).

## Parameters

The function accepts a single object with the following properties:

| Property | Type | Required | Default | Description |
|----------|------|----------|---------|-------------|
| `fileUri` | string | iOS/Android: yes | - | Path to the audio file to analyze |
| `arrayBuffer` | ArrayBuffer | No | - | Raw audio data. Web only; native platforms require `fileUri` |
| `windowSizeMs` | number | Yes | - | Window size in milliseconds for the STFT (e.g. 25) |
| `hopLengthMs` | number | Yes | - | Hop length in milliseconds between consecutive frames (e.g. 10) |
| `nMels` | number | Yes | - | Number of mel bands to generate |
| `fMin` | number | No | 0 | Lowest frequency (in Hz) |
| `fMax` | number | No | sampleRate / 2 | Highest frequency (in Hz) |
| `windowType` | `'hann'` \| `'hamming'` | No | `'hann'` | Window function |
| `normalize` | boolean | No | false | Mean normalization |
| `logScale` | boolean | No | true | Log scaling of mel energies |
| `decodingOptions` | DecodingConfig | No | - | Audio decoding settings |
| `startTimeMs` | number | No | 0 | Start of the range to analyze |
| `endTimeMs` | number | No | - | End of the range. The range is clamped to 30 seconds (`MAX_DURATION_MS`); with no range set, the first 30 seconds are analyzed |
| `logger` | ConsoleLike | No | - | Optional logger |

## Return Value

The function returns a Promise that resolves to a `MelSpectrogram` object with the following properties:

| Property | Type | Description |
|----------|------|-------------|
| `spectrogram` | number[][] | 2D array of mel values, indexed `[time][mel]` |
| `sampleRate` | number | Sample rate of the audio in Hz |
| `nMels` | number | Number of mel bands generated |
| `timeSteps` | number | Number of time frames |
| `durationMs` | number | Duration of the audio in milliseconds |

## Example

```typescript
import { extractMelSpectrogram } from '@siteed/audio-studio';

async function generateMelSpectrogram() {
  try {
    const result = await extractMelSpectrogram({
      fileUri: 'path/to/audio.wav',
      windowSizeMs: 25,
      hopLengthMs: 10,
      nMels: 40,
      fMin: 20,
      fMax: 8000,
      normalize: true
    });
    
    console.log(`Generated mel spectrogram with ${result.timeSteps} frames`);
    console.log(`Each frame has ${result.nMels} mel bands`);
    console.log(`Duration: ${result.durationMs}ms at ${result.sampleRate}Hz`);
    
    // Use the mel spectrogram data for visualization or machine learning
    return result;
  } catch (error) {
    console.error('Error generating mel spectrogram:', error);
    throw error;
  }
}
```

## Visualization Example

Here's an example of how to visualize the mel spectrogram using the `@siteed/audio-ui` package:

```typescript
import React from 'react';
import { View } from 'react-native';
import { MelSpectrogramVisualizer } from '@siteed/audio-ui';
import { extractMelSpectrogram } from '@siteed/audio-studio';

const SpectrogramView = ({ audioUri }) => {
  const [spectrogramData, setSpectrogramData] = React.useState(null);
  
  React.useEffect(() => {
    async function loadSpectrogram() {
      if (audioUri) {
        const data = await extractMelSpectrogram({
          fileUri: audioUri,
          nMels: 80,
          windowSizeMs: 25,
          hopLengthMs: 10
        });
        setSpectrogramData(data);
      }
    }
    
    loadSpectrogram();
  }, [audioUri]);
  
  if (!spectrogramData) {
    return <View style={{ height: 200 }} />;
  }
  
  return (
    <MelSpectrogramVisualizer
      data={spectrogramData}
      height={200}
      width={320}
      colorMap="viridis"
    />
  );
};

export default SpectrogramView;
```

## Performance Considerations

- Generating mel spectrograms is computationally intensive, especially for longer audio files
- Consider using a lower number of mel bands (e.g., 40 instead of 128) for better performance
- The `windowSizeMs` and `hopLengthMs` parameters affect both the resolution and the computation time
- For real-time applications, process shorter audio segments or use lower resolution parameters 