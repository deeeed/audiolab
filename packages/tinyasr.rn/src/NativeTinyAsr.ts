import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * The New Architecture spec. Codegen builds the iOS and Android interfaces from it.
 * Every `Promise<string>` is the engine's JSON; see `types/backend.ts` for the shapes.
 */
export interface Spec extends TurboModule {
  getEngineInfo(): Promise<string>;
  loadModel(
    modelPath: string,
    vadPath: string,
    paragraphModelPath: string,
    threads: number
  ): Promise<string>;
  unloadModel(modelId: string): Promise<boolean>;
  createSession(
    modelId: string,
    language: string,
    beam: number,
    lowCpu: boolean,
    contextTitle: string,
    contextDescription: string,
    contextCaption: string,
    contextScore: number
  ): Promise<string>;
  feedSession(
    sessionId: string,
    pcmBase64: string,
    format: string
  ): Promise<string>;
  finishSession(sessionId: string): Promise<string>;
  releaseSession(sessionId: string): Promise<boolean>;
  transcribeFile(
    modelId: string,
    jobId: string,
    path: string,
    language: string,
    beam: number,
    contextTitle: string,
    contextDescription: string,
    contextCaption: string,
    contextScore: number
  ): Promise<string>;
  transcribeSamples(
    modelId: string,
    jobId: string,
    pcmBase64: string,
    format: string,
    language: string,
    beam: number,
    contextTitle: string,
    contextDescription: string,
    contextCaption: string,
    contextScore: number
  ): Promise<string>;
  cancelTranscription(jobId: string): Promise<boolean>;
  loadLanguageDetector(
    modelPath: string,
    vadPath: string,
    threads: number
  ): Promise<string>;
  unloadLanguageDetector(detectorId: string): Promise<boolean>;
  detectLanguage(
    detectorId: string,
    pcmBase64: string,
    format: string,
    candidates: string
  ): Promise<string>;
  detectLanguageInFile(
    detectorId: string,
    path: string,
    candidates: string
  ): Promise<string>;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
}

export default TurboModuleRegistry.get<Spec>('TinyAsr');
