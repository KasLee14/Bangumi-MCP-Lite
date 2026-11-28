import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { ProxyAgent } from 'undici';

export type ProxySource = 'env' | 'windows' | 'direct';

export interface ProxyPolicy {
  source: ProxySource;
  http: string | null;
  https: string | null;
  bypass: string[];
}

export interface WindowsRegistryProxy {
  enabled: boolean;
  server: string;
  override: string;
}

const WINDOWS_PROXY_TTL_MS = 15_000;

export function normalizeProxyUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /[\r\n\0]/.test(trimmed)) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function splitBypass(raw: string): string[] {
  return raw
    .toLowerCase()
    .split(/[,;\s]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function parseEnvProxy(env: NodeJS.ProcessEnv = process.env): ProxyPolicy | null {
  const rawHttp = env.HTTP_PROXY ?? env.http_proxy ?? '';
  const rawHttps = env.HTTPS_PROXY ?? env.https_proxy ?? '';
  if (!rawHttp.trim() && !rawHttps.trim()) return null;
  const http = rawHttp.trim() ? normalizeProxyUrl(rawHttp) : null;
  const https = rawHttps.trim() ? normalizeProxyUrl(rawHttps) : http;
  if (!http && !https) return null;
  return {
    source: 'env',
    http,
    https,
    bypass: splitBypass(env.NO_PROXY ?? env.no_proxy ?? ''),
  };
}

export function parseWindowsProxy(reg: WindowsRegistryProxy): ProxyPolicy | null {
  if (!reg.enabled || !reg.server.trim()) return null;
  const server = reg.server.trim();
  let http: string | null = null;
  let https: string | null = null;

  if (!server.includes('=')) {
    const url = normalizeProxyUrl(server);
    http = url;
    https = url;
  } else {
    for (const part of server.split(';').filter(Boolean)) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      const proto = part.slice(0, idx).trim().toLowerCase();
      const addr = part.slice(idx + 1).trim();
      if (proto === 'http') http = normalizeProxyUrl(addr);
      if (proto === 'https') https = normalizeProxyUrl(addr);
    }
    if (!https && http) https = http;
  }

  if (!http && !https) return null;
  return {
    source: 'windows',
    http,
    https,
    bypass: splitBypass(reg.override),
  };
}

export function parseRegQueryOutput(stdout: string): WindowsRegistryProxy {
  let enabled = false;
  let server = '';
  let override = '';

  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    const enableMatch = /^ProxyEnable\s+REG_DWORD\s+(0x[0-9a-f]+|\d+)$/i.exec(line);
    if (enableMatch) {
      enabled = Number(enableMatch[1]) !== 0;
      continue;
    }
    const serverMatch = /^ProxyServer\s+REG_SZ\s+(.*)$/i.exec(line);
    if (serverMatch) {
      server = (serverMatch[1] ?? '').trim();
      continue;
    }
    const overrideMatch = /^ProxyOverride\s+REG_SZ\s+(.*)$/i.exec(line);
    if (overrideMatch) {
      override = (overrideMatch[1] ?? '').trim();
    }
  }

  return { enabled, server, override };
}

export async function readWindowsSystemProxy(): Promise<WindowsRegistryProxy | null> {
  if (process.platform !== 'win32') return null;
  const regExe = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe');
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
  return new Promise((resolve) => {
    execFile(
      regExe,
      ['query', key],
      { windowsHide: true, timeout: 2000, maxBuffer: 64 * 1024, encoding: 'utf8' },
      (err, stdout) => {
        if (err || !stdout) {
          resolve(null);
          return;
        }
        resolve(parseRegQueryOutput(stdout));
      },
    );
  });
}

function isBypassed(policy: ProxyPolicy, targetUrl: URL): boolean {
  const host = targetUrl.hostname.toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
  const port = Number(targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80));

  for (const entry of policy.bypass) {
    if (entry === '*') return true;
    if (entry === '<local>' && !host.includes('.') && !host.includes(':')) return true;

    const portMatch = /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(entry);
    if (portMatch && Number(portMatch[2]) !== port) continue;
    const hostPattern = (portMatch ? portMatch[1]! : entry).replace(/^\[|\]$/g, '');

    if (policy.source === 'windows' || hostPattern.includes('*')) {
      const regex = new RegExp(
        `^${hostPattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`,
        'i',
      );
      if (regex.test(host)) return true;
    } else {
      const normalized = hostPattern.replace(/^\./, '');
      if (host === normalized || host.endsWith(`.${normalized}`)) return true;
    }
  }
  return false;
}

export function resolveProxyForUrl(policy: ProxyPolicy, targetUrl: string): string | null {
  if (policy.source === 'direct') return null;
  const url = new URL(targetUrl);
  if (isBypassed(policy, url)) return null;
  return url.protocol === 'https:' ? policy.https : url.protocol === 'http:' ? policy.http : null;
}

export interface ProxyResolution {
  dispatcher?: ProxyAgent;
  proxyUrl: string | null;
  source: ProxySource;
}

export class AutoProxyManager {
  private readonly agents = new Map<string, ProxyAgent>();
  private cachedWinPolicy: { policy: ProxyPolicy; expiresAt: number } | null = null;
  private readonly env: NodeJS.ProcessEnv;
  private readonly readWinProxy: () => Promise<WindowsRegistryProxy | null>;
  private readonly now: () => number;

  constructor(options?: {
    env?: NodeJS.ProcessEnv;
    readWinProxy?: () => Promise<WindowsRegistryProxy | null>;
    now?: () => number;
  }) {
    this.env = options?.env ?? process.env;
    this.readWinProxy = options?.readWinProxy ?? readWindowsSystemProxy;
    this.now = options?.now ?? Date.now;
  }

  async resolvePolicy(): Promise<ProxyPolicy> {
    const envPolicy = parseEnvProxy(this.env);
    if (envPolicy) return envPolicy;

    const current = this.now();
    if (this.cachedWinPolicy && this.cachedWinPolicy.expiresAt > current) {
      return this.cachedWinPolicy.policy;
    }

    const reg = await this.readWinProxy();
    const winPolicy = reg ? parseWindowsProxy(reg) : null;
    const policy: ProxyPolicy = winPolicy ?? { source: 'direct', http: null, https: null, bypass: [] };
    this.cachedWinPolicy = { policy, expiresAt: current + WINDOWS_PROXY_TTL_MS };
    return policy;
  }

  async getDispatcher(targetUrl: string): Promise<ProxyResolution> {
    const policy = await this.resolvePolicy();
    const proxyUrl = resolveProxyForUrl(policy, targetUrl);
    if (!proxyUrl) {
      return { proxyUrl: null, source: policy.source };
    }
    let agent = this.agents.get(proxyUrl);
    if (!agent) {
      agent = new ProxyAgent(proxyUrl);
      this.agents.set(proxyUrl, agent);
    }
    return { dispatcher: agent, proxyUrl, source: policy.source };
  }

  async close(): Promise<void> {
    const closers = [...this.agents.values()].map((agent) => agent.close().catch(() => {}));
    this.agents.clear();
    await Promise.all(closers);
  }
}
