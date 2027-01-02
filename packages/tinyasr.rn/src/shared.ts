// What the native and the web entry have in common.
export * from './models';
export * from './types/interfaces';
export { TinyAsrError } from './utils/errors';
export { TINYASR_SAMPLE_RATE } from './utils/pcm';
export { TINYASR_ENGINE_VERSION } from './version';
export { configureTinyAsrWeb } from './web/config';
export type { TinyAsrWebConfig } from './web/config';
