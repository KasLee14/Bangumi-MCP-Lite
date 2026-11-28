import { build } from 'esbuild';
import { copyFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function getAppDataBundlePath() {
  const baseDir =
    process.env.LOCALAPPDATA ||
    process.env.XDG_DATA_HOME ||
    join(process.env.HOME || process.env.USERPROFILE || resolve('.'), '.local', 'share');
  return join(baseDir, 'bangumi-mcp', 'server.mjs');
}

function readPackageVersion() {
  const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
  if (!pkg.version) {
    throw new Error('Missing version field in package.json');
  }
  return String(pkg.version);
}

export async function buildBundle(outfile = resolve('server.mjs'), options = {}) {
  const { syncAppData = false } = options;
  const version = readPackageVersion();

  await build({
    entryPoints: [resolve('src/bundle-entry.ts')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    minify: true,
    legalComments: 'none',
    define: {
      __BANGUMI_MCP_VERSION__: JSON.stringify(version),
    },
    banner: {
      js: "#!/usr/bin/env node\nimport { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
    },
  });

  const sizeKb = (statSync(outfile).size / 1024).toFixed(1);
  const appDataPath = getAppDataBundlePath();
  let syncedAppData = false;
  if (syncAppData && resolve(appDataPath) !== resolve(outfile) && existsSync(appDataPath)) {
    copyFileSync(outfile, appDataPath);
    syncedAppData = true;
  }
  return { outfile, sizeKb, version, syncedAppData, appDataPath };
}

const isEntry =
  Boolean(process.argv[1]) &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isEntry) {
  const syncAppData = process.argv.includes('--sync-appdata');
  buildBundle(resolve('server.mjs'), { syncAppData })
    .then(({ outfile, sizeKb, version, syncedAppData, appDataPath }) => {
      console.log(`Bundled standalone server v${version} -> ${outfile} (${sizeKb} KB)`);
      if (syncedAppData) {
        console.log(`Synced installed copy -> ${appDataPath}`);
      }
    })
    .catch((err) => {
      console.error('Bundle build failed:', err);
      process.exitCode = 1;
    });
}
