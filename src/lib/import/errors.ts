/** Errors that should be retried later (network, rate limit, transient AI). */
export class RetryableError extends Error {
  constructor(message: string, public delaySeconds = 60) {
    super(message);
  }
}
