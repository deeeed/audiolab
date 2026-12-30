import type { TinyAsrErrorCode } from '../types/interfaces';

export class TinyAsrError extends Error {
  readonly code: TinyAsrErrorCode;

  constructor(code: TinyAsrErrorCode, message: string) {
    super(message);
    this.name = 'TinyAsrError';
    this.code = code;
  }
}

/** Gives rejections of the native module and the worker the same shape. */
export function toTinyAsrError(error: unknown): TinyAsrError {
  if (error instanceof TinyAsrError) return error;
  const { code, message } = (error ?? {}) as {
    code?: unknown;
    message?: unknown;
  };
  return new TinyAsrError(
    typeof code === 'string' ? (code as TinyAsrErrorCode) : 'TINYASR_ERROR',
    typeof message === 'string' ? message : String(error)
  );
}
