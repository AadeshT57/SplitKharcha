import { logger } from './logger.js';

type WaitUntil = (promise: Promise<unknown>) => void;

let keepAlive: WaitUntil | null = null;

/**
 * Serverless hosts may freeze a function as soon as the response is sent. The host entry point
 * registers its `waitUntil` here so work started after responding (e.g. emails) still finishes.
 */
export function setBackgroundKeepAlive(waitUntil: WaitUntil) {
  keepAlive = waitUntil;
}

/** Runs work that must not delay or fail the response; failures are logged, never thrown. */
export function runInBackground(promise: Promise<unknown>, failureMessage: string) {
  const settled = promise.catch((err: unknown) => logger.error({ err }, failureMessage));
  keepAlive?.(settled);
}
