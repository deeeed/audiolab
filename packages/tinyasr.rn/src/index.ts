import { TinyAsrService } from './services/TinyAsrService';

const tinyAsrService = new TinyAsrService();

export default tinyAsrService;
export const TinyAsr = tinyAsrService;

export { isTinyAsrAvailable, TinyAsrService } from './services/TinyAsrService';
export * from './models';
export * from './types/interfaces';
export { TinyAsrError } from './utils/errors';
export { TINYASR_SAMPLE_RATE } from './utils/pcm';
export { configureTinyAsrWeb } from './web/config';
export type { TinyAsrWebConfig } from './web/config';
