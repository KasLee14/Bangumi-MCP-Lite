#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStdioServer } from './server.js';

export { startStdioServer };

function canonicalPath(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
}

const isEntry =
  Boolean(process.argv[1]) &&
  canonicalPath(process.argv[1]!) === canonicalPath(fileURLToPath(import.meta.url));
if (isEntry) {
  startStdioServer().catch((err) => {
    const msg = err instanceof Error ? err.stack || err.message : String(err);
    process.stderr.write(`bangumi-mcp startup failed: ${msg}\n`);
    process.exitCode = 1;
  });
}
