export interface TinyAsrWebConfig {
  /**
   * Directory that serves `tinyasr.wasm` and `tinyasr-relaxed.wasm` from this package's
   * `prebuilt/web`. Defaults to this version on jsDelivr.
   */
  wasmBasePath?: string;
  /** The bytes of one of the two files. Skips the download. */
  wasmBinary?: ArrayBuffer | Uint8Array;
}

let config: TinyAsrWebConfig = {};

/** Web only. Call it before the first model is loaded. Does nothing on iOS and Android. */
export function configureTinyAsrWeb(next: TinyAsrWebConfig): void {
  config = { ...config, ...next };
}

export function getTinyAsrWebConfig(): Readonly<TinyAsrWebConfig> {
  return config;
}

/** Relative URLs mean nothing inside a Blob worker, so resolve them on the page. */
export function toAbsoluteUrl(url: string): string {
  return new URL(url, globalThis.document?.baseURI ?? globalThis.location?.href)
    .href;
}

export function getWasmSource(packageVersion: string): {
  url: string;
  relaxedUrl: string;
  binary?: ArrayBuffer | Uint8Array;
} {
  const base =
    config.wasmBasePath ??
    `https://cdn.jsdelivr.net/npm/@siteed/tinyasr.rn@${packageVersion}/prebuilt/web/`;
  const directory = toAbsoluteUrl(base.endsWith('/') ? base : `${base}/`);
  return {
    url: `${directory}tinyasr.wasm`,
    relaxedUrl: `${directory}tinyasr-relaxed.wasm`,
    binary: config.wasmBinary,
  };
}
