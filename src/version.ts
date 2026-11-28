import { createRequire } from 'node:module';

declare const __BANGUMI_MCP_VERSION__: string | undefined;

function resolveAppVersion(): string {
  if (typeof __BANGUMI_MCP_VERSION__ === 'string' && __BANGUMI_MCP_VERSION__.length > 0) {
    return __BANGUMI_MCP_VERSION__;
  }
  const require = createRequire(import.meta.url);
  const pkg = require('../package.json') as { version?: string };
  if (!pkg.version) {
    throw new Error('Unable to read version from package.json');
  }
  return pkg.version;
}

export const APP_VERSION: string = resolveAppVersion();
