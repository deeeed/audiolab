import { TinyAsrService } from './services/TinyAsrService';

const tinyAsrService = new TinyAsrService();

export default tinyAsrService;
export const TinyAsr = tinyAsrService;

export { isTinyAsrAvailable, TinyAsrService } from './services/TinyAsrService';
export * from './shared';
