import type { ApiInterface } from '../types/api';
import type {
  AudioTaggingModelConfig,
  AudioTaggingInitResult,
  AudioTaggingResult,
  AudioTaggingProcessOptions,
} from '../types/interfaces';
import { cleanFilePath } from '../utils/fileUtils';

/**
 * Service for Audio Tagging functionality
 */
export class AudioTaggingService {
  private initialized = false;
  private api: ApiInterface;

  constructor(api: ApiInterface) {
    this.api = api;
  }

  /**
   * Initialize the Audio Tagging engine
   * @param config The Audio Tagging model configuration
   * @returns Promise resolving to initialization result
   */
  public async initialize(
    config: AudioTaggingModelConfig
  ): Promise<AudioTaggingInitResult> {
    try {
      // First validate library
      const validation = await this.api.validateLibraryLoaded();
      if (!validation.loaded) {
        throw new Error(`Library validation failed: ${validation.status}`);
      }

      const cleanedConfig = {
        ...config,
        modelDir: cleanFilePath(config.modelDir),
      };
      const result = await this.api.initAudioTagging(cleanedConfig);
      this.initialized = result.success;
      return result;
    } catch (error) {
      this.initialized = false;
      throw error;
    }
  }

  /**
   * Get the initialized status
   */
  public isInitialized(): boolean {
    return this.initialized;
  }

  /**
   * Process and compute audio tagging in a single call
   * This method properly manages resources throughout the operation
   * for both file-based and sample-based processing.
   * @param options Options for processing audio
   * @returns Promise resolving to the audio tagging result
   */
  public async processAndCompute(
    options: AudioTaggingProcessOptions
  ): Promise<AudioTaggingResult> {
    if (!this.initialized) {
      throw new Error(
        'Audio Tagging is not initialized. Call initialize() first.'
      );
    }

    const result = await this.process(options);
    // The engine only knows the topK from initialize().
    return options.topK && options.topK > 0 && result.events
      ? { ...result, events: result.events.slice(0, options.topK) }
      : result;
  }

  private process(
    options: AudioTaggingProcessOptions
  ): Promise<AudioTaggingResult> {
    // Use our safer dedicated methods for both files and samples
    if (options.filePath) {
      return this.api.processAndComputeAudioTagging({
        filePath: cleanFilePath(options.filePath),
        topK: options.topK,
      });
    } else if (options.samples && options.sampleRate) {
      return this.api.processAndComputeAudioSamples({
        sampleRate: options.sampleRate,
        samples: options.samples,
        topK: options.topK,
      });
    } else {
      throw new Error(
        'Either filePath or (samples and sampleRate) must be provided'
      );
    }
  }

  /**
   * Release Audio Tagging resources
   */
  public async release(): Promise<{ released: boolean }> {
    const result = await this.api.releaseAudioTagging();
    if (result.released) {
      this.initialized = false;
    }
    return result;
  }
}
