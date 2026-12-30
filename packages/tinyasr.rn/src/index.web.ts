// The `browser` entry in package.json, for bundlers that do not know `.web` files.
import { TinyAsrService } from './services/TinyAsrService.web';

const tinyAsrService = new TinyAsrService();

export default tinyAsrService;
export const TinyAsr = tinyAsrService;

export {
  isTinyAsrAvailable,
  TinyAsrService,
} from './services/TinyAsrService.web';
export * from './shared';
