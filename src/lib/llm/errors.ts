import type { LlmProviderId } from "./types";

export class LlmError extends Error {
  readonly provider: LlmProviderId;
  readonly status?: number;

  constructor(
    provider: LlmProviderId,
    message: string,
    options?: { status?: number; cause?: unknown },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "LlmError";
    this.provider = provider;
    this.status = options?.status;
  }
}
