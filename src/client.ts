import { fetch as undiciFetch, type RequestInit as UndiciRequestInit, type Response as UndiciResponse } from 'undici';
import { BangumiError } from './errors.js';
import { AutoProxyManager } from './proxy.js';
import { APP_VERSION } from './version.js';

export const BGM_V0_ORIGIN = 'https://api.bgm.tv';
export const BGM_P1_ORIGIN = 'https://next.bgm.tv';
const DEFAULT_USER_AGENT = `bangumi-mcp-lite/${APP_VERSION} (local-readonly-mcp; https://github.com/KasLee14/Bangumi-MCP-Lite)`;
const DEFAULT_TIMEOUT_MS = 25_000;
const MAX_CONCURRENCY = 4;
const MAX_RETRIES = 2;

export type QueryValue = string | number | boolean | readonly (string | number)[] | undefined | null;

export interface RequestOptions {
  method?: 'GET' | 'POST';
  query?: Record<string, QueryValue>;
  body?: unknown;
  signal?: AbortSignal;
}

export type FetchLike = (url: string, init: UndiciRequestInit) => Promise<UndiciResponse>;

export interface BangumiClientOptions {
  timeoutMs?: number;
  userAgent?: string;
  proxyManager?: AutoProxyManager;
  fetchFn?: FetchLike;
  maxConcurrency?: number;
}

class Semaphore {
  private active = 0;
  private readonly queue: (() => void)[] = [];

  constructor(private readonly max: number) {}

  async run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) {
      throw new BangumiError('BGM_TIMEOUT', '请求已取消。');
    }
    if (this.active >= this.max) {
      await new Promise<void>((resolve, reject) => {
        const onAbort = () => {
          const idx = this.queue.indexOf(onRelease);
          if (idx >= 0) this.queue.splice(idx, 1);
          reject(new BangumiError('BGM_TIMEOUT', '请求在排队等待期间被取消。'));
        };
        const onRelease = () => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        this.queue.push(onRelease);
      });
    }
    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

function buildUrl(origin: string, path: string, query?: Record<string, QueryValue>): string {
  const url = new URL(path, origin);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null) continue;
      if (Array.isArray(value)) {
        for (const item of value) url.searchParams.append(key, String(item));
      } else {
        url.searchParams.append(key, String(value));
      }
    }
  }
  return url.href;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new BangumiError('BGM_TIMEOUT', '请求已取消。'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new BangumiError('BGM_TIMEOUT', '请求已取消。'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function parseRetryAfterMs(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0 && seconds <= 5) {
    return Math.round(seconds * 1000);
  }
  return null;
}

export class BangumiClient {
  private readonly timeoutMs: number;
  private readonly userAgent: string;
  private readonly proxyManager: AutoProxyManager;
  private readonly fetchFn: FetchLike;
  private readonly semaphore: Semaphore;

  constructor(options?: BangumiClientOptions) {
    const envTimeout = Number(process.env.BANGUMI_REQUEST_TIMEOUT_MS);
    this.timeoutMs =
      options?.timeoutMs ??
      (Number.isInteger(envTimeout) && envTimeout >= 1000 && envTimeout <= 120_000
        ? envTimeout
        : DEFAULT_TIMEOUT_MS);
    this.userAgent = options?.userAgent ?? DEFAULT_USER_AGENT;
    this.proxyManager = options?.proxyManager ?? new AutoProxyManager();
    this.fetchFn = options?.fetchFn ?? ((url, init) => undiciFetch(url, init));
    this.semaphore = new Semaphore(options?.maxConcurrency ?? MAX_CONCURRENCY);
  }

  async v0<T = unknown>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(BGM_V0_ORIGIN, path, options);
  }

  async p1<T = unknown>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(BGM_P1_ORIGIN, path, options);
  }

  async close(): Promise<void> {
    await this.proxyManager.close();
  }

  private async request<T>(origin: string, path: string, options: RequestOptions = {}): Promise<T> {
    const method = options.method ?? 'GET';
    const url = buildUrl(origin, path, options.query);
    return this.semaphore.run(() => this.requestWithRetry<T>(url, method, options.body, options.signal), options.signal);
  }

  private async requestWithRetry<T>(
    url: string,
    method: 'GET' | 'POST',
    body: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    let lastError: BangumiError | null = null;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
      const proxy = await this.proxyManager.getDispatcher(url);
      const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
      const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

      const headers: Record<string, string> = {
        Accept: 'application/json',
        'User-Agent': this.userAgent,
      };
      let payload: string | undefined;
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
      }

      const init: UndiciRequestInit = {
        method,
        headers,
        signal: combinedSignal,
        ...(payload !== undefined ? { body: payload } : {}),
        ...(proxy.dispatcher ? { dispatcher: proxy.dispatcher } : {}),
      };

      let response: UndiciResponse;
      try {
        response = await this.fetchFn(url, init);
      } catch (err) {
        if (signal?.aborted) {
          throw new BangumiError('BGM_TIMEOUT', '请求已被调用方取消。', { cause: err });
        }
        if (timeoutSignal.aborted) {
          lastError = new BangumiError(
            'BGM_TIMEOUT',
            `请求 Bangumi 超时（>${this.timeoutMs}ms）。`,
            {
              hint: proxy.proxyUrl
                ? `当前通过 ${proxy.source} 代理（${proxy.proxyUrl}）访问，请检查代理节点是否可用。`
                : '当前为直连模式，如本机需走代理请确认系统代理或 TUN 模式已开启。',
              cause: err,
            },
          );
          if (attempt < MAX_RETRIES) {
            await sleep(400 * (attempt + 1), signal);
            continue;
          }
          throw lastError;
        }
        const detail = err instanceof Error ? err.message : String(err);
        throw new BangumiError('BGM_NETWORK_ERROR', `连接 Bangumi 失败：${detail}`, {
          hint: proxy.proxyUrl
            ? `当前走 ${proxy.source} 代理 ${proxy.proxyUrl}，请确认本地代理端口处于运行状态。`
            : '当前为直连模式，如本机需走代理请设置 HTTPS_PROXY 或开启系统代理 / TUN 模式。',
          cause: err,
        });
      }

      if (response.status === 429 || (response.status >= 502 && response.status <= 504)) {
        const retryAfter = parseRetryAfterMs(response.headers.get('retry-after'));
        await response.body?.cancel().catch(() => {});
        lastError = new BangumiError(
          response.status === 429 ? 'BGM_RATE_LIMITED' : 'BGM_UPSTREAM_ERROR',
          response.status === 429
            ? 'Bangumi 接口触发限流（HTTP 429），请稍后重试。'
            : `Bangumi 上游暂时不可用（HTTP ${response.status}）。`,
          { status: response.status },
        );
        if (attempt < MAX_RETRIES) {
          await sleep(retryAfter ?? 400 * (attempt + 1) ** 2, signal);
          continue;
        }
        throw lastError;
      }

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        let detail = '';
        try {
          const parsed = JSON.parse(errText) as { title?: string; description?: string; message?: string };
          detail = parsed.description || parsed.message || parsed.title || '';
        } catch {
          detail = errText.slice(0, 200);
        }

        if (response.status === 404) {
          throw new BangumiError('BGM_NOT_FOUND', `未找到对应资源（HTTP 404）${detail ? `：${detail}` : ''}。`, {
            status: 404,
            hint: '请核对 ID 或用户名；若目标为 NSFW（R18）条目，匿名公开模式无法访问。',
          });
        }
        if (response.status === 401 || response.status === 403) {
          throw new BangumiError(
            'BGM_AUTH_OR_NSFW_RESTRICTED',
            `访问被拒绝（HTTP ${response.status}）${detail ? `：${detail}` : ''}。`,
            {
              status: response.status,
              hint: '当前服务为匿名只读模式，无法读取需要账户授权的私有或受限资源。',
            },
          );
        }
        if (response.status === 400 || response.status === 422) {
          throw new BangumiError('INVALID_INPUT', `Bangumi 拒绝了请求参数（HTTP ${response.status}）${detail ? `：${detail}` : ''}。`, {
            status: response.status,
          });
        }
        throw new BangumiError(
          'BGM_UPSTREAM_ERROR',
          `Bangumi 接口返回异常状态（HTTP ${response.status}）${detail ? `：${detail}` : ''}。`,
          { status: response.status },
        );
      }

      const text = await response.text();
      try {
        return JSON.parse(text) as T;
      } catch (err) {
        throw new BangumiError('INVALID_RESPONSE', 'Bangumi 返回了无法解析的非 JSON 内容。', { cause: err });
      }
    }

    throw lastError ?? new BangumiError('BGM_UPSTREAM_ERROR', 'Bangumi 请求重试后仍失败。');
  }
}
