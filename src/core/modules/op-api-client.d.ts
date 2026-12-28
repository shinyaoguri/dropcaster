import type { OpSketchMeta, OpCodeTab } from './op-sketch-builder.js';

export interface OpenProcessingApiClientOptions {
  apiToken?: string;
  apiRequestIntervalMs?: number;
}

export interface OpApiRequestOptions {
  /** true なら、ブラウザと Service Worker のキャッシュを使わずに取得元へ取りにいく (届かなければ失敗する) */
  reload?: boolean;
}

export interface OpSketchUserInfo {
  userId: string;
  userName: string;
  userUrl: string;
  sketchTitle: string;
  sketchDescription: string;
  sketchId: string;
  sketchUrl: string;
}

export interface OpSketchUserInfoError {
  error: string;
  sketchId: string;
}

/** `'error' in result` で失敗アームへ narrow する (strictNullChecks が off でも機能する in-narrowing)。 */
export type OpSketchUserInfoResult = OpSketchUserInfo | OpSketchUserInfoError;

export class OpenProcessingApiClient {
  constructor(options?: OpenProcessingApiClientOptions);
  getSketch(sketchId: string | number, options?: OpApiRequestOptions): Promise<OpSketchMeta>;
  getSketchCode(sketchId: string | number, options?: OpApiRequestOptions): Promise<OpCodeTab[]>;
  getSketchUserInfo(sketchId: string | number): Promise<OpSketchUserInfoResult>;
  getUser(userId: string | number): Promise<Record<string, unknown> | null>;
}

export class OpenProcessingRateLimitError extends Error {
  readonly name: 'OpenProcessingRateLimitError';
  readonly retryAfterMs: number;
  constructor(retryAfterMs: number, message?: string);
}

export function fetchUserDataForSketches(
  sketchIds: Array<string | number>,
  options?: OpenProcessingApiClientOptions & {
    onProgress?: (info: { index: number; total: number; sketchId: string | number; result: OpSketchUserInfoResult }) => void;
  }
): Promise<OpSketchUserInfoResult[]>;
