import { build } from 'esbuild';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_BUNDLE_OUT = resolve(REPO_ROOT, 'bin/server.mjs');
export const DEFAULT_LICENSE_PATH = resolve(REPO_ROOT, 'LICENSE');

const THIRD_PARTY_SECTION_MARKER =
  '================================================================================\n' +
  'THIRD-PARTY SOFTWARE NOTICES AND INFORMATION\n' +
  '================================================================================';

export function getAppDataBundlePath() {
  const baseDir =
    process.env.LOCALAPPDATA ||
    process.env.XDG_DATA_HOME ||
    join(process.env.HOME || process.env.USERPROFILE || REPO_ROOT, '.local', 'share');
  return join(baseDir, 'bangumi-mcp', 'server.mjs');
}

function readPackageVersion() {
  const pkg = JSON.parse(readFileSync(resolve(REPO_ROOT, 'package.json'), 'utf8'));
  if (!pkg.version) {
    throw new Error('Missing version field in package.json');
  }
  return String(pkg.version);
}

function normalizeNewlines(text) {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function compareCodePoints(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isSamePath(a, b) {
  const ra = resolve(a);
  const rb = resolve(b);
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

function extractLicenseField(pkgJson) {
  if (typeof pkgJson.license === 'string' && pkgJson.license.trim()) {
    return pkgJson.license.trim();
  }
  if (pkgJson.license && typeof pkgJson.license.type === 'string' && pkgJson.license.type.trim()) {
    return pkgJson.license.type.trim();
  }
  if (Array.isArray(pkgJson.licenses) && pkgJson.licenses.length > 0) {
    return pkgJson.licenses
      .map((item) => (typeof item === 'string' ? item : item?.type))
      .filter(Boolean)
      .join(' OR ');
  }
  return 'UNKNOWN';
}

export function collectBundledThirdPartyPackages(metafile) {
  const outputEntries = Object.values(metafile?.outputs || {});
  const inputPaths = new Set();
  for (const output of outputEntries) {
    for (const [inputPath, info] of Object.entries(output?.inputs || {})) {
      if ((info?.bytesInOutput ?? 1) > 0) {
        inputPaths.add(inputPath);
      }
    }
  }
  if (inputPaths.size === 0) {
    for (const inputPath of Object.keys(metafile?.inputs || {})) {
      inputPaths.add(inputPath);
    }
  }

  const pkgDirs = new Set();
  const marker = 'node_modules/';

  for (const rawInputPath of inputPaths) {
    // Strip esbuild plugin namespaces (length >= 2) without touching Windows drive letters like C:/
    const withoutNamespace = rawInputPath.replace(/^[a-zA-Z0-9_-]{2,}:/, '');
    const normalized = withoutNamespace.replace(/\\/g, '/');
    const lastIdx = normalized.lastIndexOf(marker);
    if (lastIdx === -1) continue;

    const after = normalized.slice(lastIdx + marker.length);
    const match = after.match(/^(@[^/]+\/[^/]+|[^/]+)\//);
    if (!match) continue;

    const pkgDirRel = normalized.slice(0, lastIdx + marker.length) + match[1];
    const resolvedDir = resolve(REPO_ROOT, pkgDirRel);
    pkgDirs.add(existsSync(resolvedDir) ? realpathSync(resolvedDir) : resolvedDir);
  }

  const seenPkgKeys = new Set();
  const packages = [];
  for (const pkgDir of pkgDirs) {
    const pkgJsonPath = join(pkgDir, 'package.json');
    if (!existsSync(pkgJsonPath)) {
      throw new Error(`Missing package.json in bundled package directory: ${pkgDir}`);
    }
    const pkgJson = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
    const name = String(pkgJson.name || '');
    const version = String(pkgJson.version || '');
    const pkgKey = `${name}@${version}`;
    if (seenPkgKeys.has(pkgKey)) continue;
    seenPkgKeys.add(pkgKey);

    const license = extractLicenseField(pkgJson);

    const noticeFiles = readdirSync(pkgDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /^(licen[cs]e|copying|notice)(\..+)?$/i.test(entry.name))
      .map((entry) => entry.name)
      .sort(compareCodePoints);

    if (noticeFiles.length === 0) {
      throw new Error(`Missing LICENSE/NOTICE file in bundled package ${pkgKey} (${pkgDir})`);
    }

    const notices = noticeFiles.map((fileName) => ({
      fileName,
      content: normalizeNewlines(readFileSync(join(pkgDir, fileName), 'utf8')).trim(),
    }));

    packages.push({ name, version, license, notices });
  }

  packages.sort((a, b) => compareCodePoints(a.name, b.name) || compareCodePoints(a.version, b.version));
  return packages;
}

export function formatThirdPartyNoticesSection(packages) {
  const lines = [
    THIRD_PARTY_SECTION_MARKER,
    '',
    'The standalone bundle (bin/server.mjs) incorporates code from the following',
    'third-party open-source packages. The original copyright notices and license',
    'texts are reproduced below.',
    '',
    'Bundled packages:',
    ...packages.map((pkg) => `- ${pkg.name}@${pkg.version} (${pkg.license})`),
  ];

  for (const pkg of packages) {
    lines.push(
      '',
      '--------------------------------------------------------------------------------',
      `${pkg.name}@${pkg.version}`,
      `License: ${pkg.license}`,
      '--------------------------------------------------------------------------------',
    );
    for (const notice of pkg.notices) {
      if (pkg.notices.length > 1) {
        lines.push('', `--- ${notice.fileName} ---`);
      }
      lines.push('', notice.content);
    }
  }

  return lines.join('\n');
}

export function updateLicenseWithThirdPartyNotices(licensePath, packages) {
  if (!existsSync(licensePath)) {
    throw new Error(`Missing root LICENSE file: ${licensePath}`);
  }
  const existing = normalizeNewlines(readFileSync(licensePath, 'utf8'));
  const markerIdx = existing.indexOf(THIRD_PARTY_SECTION_MARKER);
  const baseLicense = (markerIdx === -1 ? existing : existing.slice(0, markerIdx)).trimEnd();
  const merged = `${baseLicense}\n\n${formatThirdPartyNoticesSection(packages)}\n`;
  writeFileSync(licensePath, merged, 'utf8');
}

export async function buildBundle(outfile = DEFAULT_BUNDLE_OUT, options = {}) {
  const resolvedOutfile = resolve(outfile);
  const {
    syncAppData = false,
    licensePath = isSamePath(resolvedOutfile, DEFAULT_BUNDLE_OUT) ? DEFAULT_LICENSE_PATH : null,
  } = options;
  const version = readPackageVersion();
  mkdirSync(dirname(resolvedOutfile), { recursive: true });

  const result = await build({
    absWorkingDir: REPO_ROOT,
    entryPoints: [resolve(REPO_ROOT, 'src/bundle-entry.ts')],
    outfile: resolvedOutfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    minify: true,
    legalComments: 'eof',
    metafile: true,
    define: {
      __BANGUMI_MCP_VERSION__: JSON.stringify(version),
    },
    banner: {
      js: [
        '#!/usr/bin/env node',
        '// Bundled third-party licenses: see LICENSE',
        "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
      ].join('\n'),
    },
  });

  const bundledPackages = collectBundledThirdPartyPackages(result.metafile);
  if (licensePath) {
    updateLicenseWithThirdPartyNotices(licensePath, bundledPackages);
  }

  const sizeKb = (statSync(resolvedOutfile).size / 1024).toFixed(1);
  const appDataPath = getAppDataBundlePath();
  let syncedAppData = false;
  if (syncAppData && !isSamePath(appDataPath, resolvedOutfile) && existsSync(appDataPath)) {
    copyFileSync(resolvedOutfile, appDataPath);
    syncedAppData = true;
  }
  return {
    outfile: resolvedOutfile,
    sizeKb,
    version,
    syncedAppData,
    appDataPath,
    licensePath,
    bundledPackageCount: bundledPackages.length,
  };
}

const isEntry =
  Boolean(process.argv[1]) &&
  isSamePath(process.argv[1], fileURLToPath(import.meta.url));
if (isEntry) {
  const syncAppData = process.argv.includes('--sync-appdata');
  buildBundle(DEFAULT_BUNDLE_OUT, { syncAppData })
    .then(({ outfile, sizeKb, version, syncedAppData, appDataPath, licensePath, bundledPackageCount }) => {
      console.log(`Bundled standalone server v${version} -> ${outfile} (${sizeKb} KB)`);
      if (licensePath) {
        console.log(`Updated third-party notices (${bundledPackageCount} packages) -> ${licensePath}`);
      }
      if (syncedAppData) {
        console.log(`Synced installed copy -> ${appDataPath}`);
      }
    })
    .catch((err) => {
      console.error('Bundle build failed:', err);
      process.exitCode = 1;
    });
}
