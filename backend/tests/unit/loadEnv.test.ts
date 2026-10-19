import { describe, expect, it } from 'vitest';
import { envFilesFor } from '../../src/config/loadEnv.js';

const having = (...files: string[]) => (file: string) => files.includes(file);

describe('settings file selection', () => {
  it('a developer machine uses .env.local and ignores the production .env', () => {
    expect(envFilesFor(undefined, having('.env', '.env.local'))).toEqual(['.env.local']);
    expect(envFilesFor('development', having('.env', '.env.local'))).toEqual(['.env.local']);
  });

  it('falls back to .env when there is no .env.local (a production host)', () => {
    expect(envFilesFor(undefined, having('.env'))).toEqual(['.env']);
  });

  it('production never reads .env.local', () => {
    expect(envFilesFor('production', having('.env', '.env.local'))).toEqual(['.env']);
  });

  it('tests never read the production .env', () => {
    expect(envFilesFor('test', having('.env', '.env.local', '.env.test'))).toEqual(['.env.test', '.env.local']);
    expect(envFilesFor('test', having('.env'))).toEqual([]);
  });
});
