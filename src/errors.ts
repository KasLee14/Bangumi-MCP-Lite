export type BangumiErrorCode =
  | 'INVALID_INPUT'
  | 'BGM_NOT_FOUND'
  | 'BGM_AUTH_OR_NSFW_RESTRICTED'
  | 'BGM_RATE_LIMITED'
  | 'BGM_UPSTREAM_ERROR'
  | 'BGM_NETWORK_ERROR'
  | 'BGM_TIMEOUT'
  | 'INVALID_RESPONSE';

export interface ErrorPayload {
  error: {
    code: BangumiErrorCode;
    message: string;
    status?: number;
    hint?: string;
  };
}

export class BangumiError extends Error {
  readonly code: BangumiErrorCode;
  readonly status?: number;
  readonly hint?: string;

  constructor(
    code: BangumiErrorCode,
    message: string,
    options?: { status?: number; hint?: string; cause?: unknown },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'BangumiError';
    this.code = code;
    this.status = options?.status;
    this.hint = options?.hint;
  }

  toPayload(): ErrorPayload {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.status !== undefined ? { status: this.status } : {}),
        ...(this.hint !== undefined ? { hint: this.hint } : {}),
      },
    };
  }
}

export function toErrorPayload(err: unknown): ErrorPayload {
  if (err instanceof BangumiError) {
    return err.toPayload();
  }
  const message = err instanceof Error ? err.message : String(err);
  return {
    error: {
      code: 'BGM_UPSTREAM_ERROR',
      message: message || '发生未知错误。',
    },
  };
}
