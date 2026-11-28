import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { BangumiClient } from '../dist/client.js';
import { COMPACT_INSTRUCTIONS, createBangumiServer, FULL_INSTRUCTIONS, SERVER_VERSION } from '../dist/server.js';
import {
  AutoProxyManager,
  parseEnvProxy,
  parseRegQueryOutput,
  parseWindowsProxy,
  resolveProxyForUrl,
} from '../dist/proxy.js';
import { cleanBbcode, truncateText } from '../dist/formatters.js';
import { PACKAGE_BOOTSTRAP_CODE, parseArgs } from '../scripts/setup-dsh.mjs';

const COMPACT_TOOLS = [
  'search',
  'browse',
  'get_details',
  'get_relations',
  'get_subject_comments',
  'get_user_collections',
];

const FULL_TOOLS = [
  'get_calendar',
  'search_subjects',
  'browse_subjects',
  'get_subject',
  'get_subject_relations',
  'get_subject_characters',
  'get_subject_persons',
  'get_subject_comments',
  'get_episodes',
  'get_episode',
  'search_persons',
  'get_person',
  'get_person_subjects',
  'get_person_characters',
  'search_characters',
  'get_character',
  'get_user_collections',
];

function mockJsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ 'content-type': 'application/json' }),
    text: async () => JSON.stringify(data),
    body: { cancel: async () => {} },
  };
}

function createMockClient(requests = []) {
  return new BangumiClient({
    proxyManager: new AutoProxyManager({ env: {}, readWinProxy: async () => null }),
    fetchFn: async (url, init) => {
      requests.push({ url, method: init.method, body: init.body });
      if (url.startsWith('https://api.bgm.tv/calendar')) {
        return mockJsonResponse([
          {
            weekday: { id: 6, cn: '星期六', ja: '土曜日', en: 'Sat' },
            items: [{ id: 100, type: 2, name: 'Test Anime', name_cn: '测试动画' }],
          },
        ]);
      }
      if (url.startsWith('https://api.bgm.tv/v0/search/subjects')) {
        return mockJsonResponse({
          total: 2,
          data: [
            {
              id: 237,
              type: 2,
              name: '攻殻機動隊',
              name_cn: '攻壳机动队',
              date: '1995-11-18',
              platform: '剧场版',
              rating: { score: 8.9, rank: 10, total: 8000 },
              eps: 1,
            },
          ],
        });
      }
      if (url.startsWith('https://api.bgm.tv/v0/subjects/237/persons')) {
        return mockJsonResponse([
          { id: 123, name: '押井守', type: 1, career: ['producer'], relation: '导演' },
        ]);
      }
      if (url.startsWith('https://api.bgm.tv/v0/subjects/237')) {
        return mockJsonResponse({
          id: 237,
          type: 2,
          name: '攻殻機動隊',
          name_cn: '攻壳机动队',
          summary: '赛博朋克经典',
          rating: { score: 8.9, rank: 10, total: 8000 },
        });
      }
      if (url.startsWith('https://api.bgm.tv/v0/episodes?')) {
        return mockJsonResponse({
          total: 1,
          data: [{ id: 96821, subject_id: 237, type: 0, sort: 1, ep: 1, name: 'EP1' }],
        });
      }
      if (url.startsWith('https://api.bgm.tv/v0/episodes/96821')) {
        return mockJsonResponse({
          id: 96821,
          subject_id: 237,
          type: 0,
          sort: 1,
          ep: 1,
          name: 'EP1',
          desc: '剧场版正片',
        });
      }
      if (url.startsWith('https://next.bgm.tv/p1/subjects/237/comments')) {
        return mockJsonResponse({
          total: 1,
          data: [
            {
              id: 1001,
              user: { id: 1, username: 'tester', nickname: '测试者' },
              rate: 9,
              type: 2,
              comment: '[b]经典[/b]赛博朋克',
              updatedAt: 1700000000,
            },
          ],
        });
      }
      if (url.startsWith('https://api.bgm.tv/v0/users/sai/collections')) {
        return mockJsonResponse({
          total: 1,
          data: [
            {
              subject_id: 237,
              type: 2,
              rate: 9,
              tags: ['经典'],
              comment: '很棒',
              subject: { id: 237, type: 2, name: '攻殻機動隊', name_cn: '攻壳机动队' },
            },
          ],
        });
      }
      return mockJsonResponse({ title: 'Not Found' }, 404);
    },
  });
}

test('Unified package metadata, locales, docs, icon, portable cordis.patch.yml, and versions are complete and aligned', () => {
  const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
  assert.equal(pkg.version, SERVER_VERSION, 'package.json version must match SERVER_VERSION');
  assert.notEqual(pkg.private, true, 'package.json must be publishable (not private)');
  assert.equal(pkg.dependencies, undefined, 'runtime dependencies should be bundled so npx/DSH installs are zero-dep');
  assert.ok(pkg.description && pkg.description.length > 5);
  assert.equal(pkg.icon, './dsh/icon.svg');
  assert.equal(pkg.dsh?.bundle?.patch, './dsh/cordis.patch.yml');
  assert.equal(pkg.bin?.['bangumi-mcp-lite'], 'bin/server.mjs');
  assert.equal(pkg.exports['.'], './bin/server.mjs');
  assert.equal(pkg.exports['./server'], './bin/server.mjs');
  assert.equal(pkg.exports['./dsh/*'], './dsh/*');
  assert.equal(pkg.exports['./cordis.patch.yml'], './dsh/cordis.patch.yml');
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json');
  assert.equal(pkg.exports['./package.json'], './package.json');
  for (const requiredFile of ['bin/server.mjs', 'dsh/cordis.patch.yml', 'dsh/icon.svg', 'locale', 'docs', 'README.md', 'LICENSE']) {
    assert.ok(pkg.files.includes(requiredFile), `missing ${requiredFile} in package.json files`);
  }

  assert.ok(existsSync(resolve('dsh/icon.svg')));
  assert.ok(readFileSync(resolve('dsh/icon.svg'), 'utf8').includes('<svg'));
  assert.ok(existsSync(resolve('docs/DETAIL.md')));
  assert.ok(existsSync(resolve('LICENSE')));

  const serverBundleHead = readFileSync(resolve('bin/server.mjs'), 'utf8').slice(0, 64);
  assert.ok(serverBundleHead.startsWith('#!/usr/bin/env node\n'), 'bin/server.mjs must start with LF node shebang');

  for (const loc of ['zh-CN.json', 'zh.json', 'en.json']) {
    const data = JSON.parse(readFileSync(resolve('locale', loc), 'utf8'));
    assert.ok(data.meta?.title, `${loc} missing meta.title`);
    assert.ok(data.meta?.description, `${loc} missing meta.description`);
    assert.equal(data.meta?.detail, 'docs/DETAIL.md');
  }
  const enLocale = JSON.parse(readFileSync(resolve('locale/en.json'), 'utf8'));
  assert.ok(!/[\u4e00-\u9fff]/.test(enLocale.meta.description), 'locale/en.json description should be in English');

  const patch = readFileSync(resolve('dsh/cordis.patch.yml'), 'utf8');
  assert.ok(patch.includes('failOnStartupError: true'), 'dsh/cordis.patch.yml must enable failOnStartupError');
  assert.ok(patch.includes("command: 'node'"), 'dsh/cordis.patch.yml must use portable node command');
  assert.ok(
    patch.includes(`'${PACKAGE_BOOTSTRAP_CODE.replace(/'/g, "''")}'`),
    'dsh/cordis.patch.yml must stay in sync with PACKAGE_BOOTSTRAP_CODE (run npm run setup:dsh)',
  );
  assert.ok(!/[A-Za-z]:[\\/]/.test(patch), 'dsh/cordis.patch.yml must not contain Windows absolute paths');
  assert.ok(!/\/Users\/|\/home\//.test(patch), 'dsh/cordis.patch.yml must not contain Unix home absolute paths');

  // Strict CLI arg parsing in setup-dsh.mjs
  assert.equal(parseArgs(['--write-dsh']).writeDsh, true);
  assert.equal(parseArgs(['--write-root']).writeDsh, true);
  assert.throws(() => parseArgs(['--unknown-flag']), /Unknown option/);
});

test('proxy parsing supports env vars, Windows registry Clash output, and bypass rules', async () => {
  const regText = `
HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings
    ProxyEnable    REG_DWORD    0x1
    ProxyServer    REG_SZ    127.0.0.1:7890
    ProxyOverride    REG_SZ    localhost;127.*;*.local;<local>
`;
  const parsed = parseRegQueryOutput(regText);
  const winPolicy = parseWindowsProxy(parsed);
  assert.ok(winPolicy);
  assert.equal(resolveProxyForUrl(winPolicy, 'https://api.bgm.tv/v0/subjects/1'), 'http://127.0.0.1:7890');
  assert.equal(resolveProxyForUrl(winPolicy, 'http://127.0.0.1:8080/test'), null);
  assert.equal(resolveProxyForUrl(winPolicy, 'http://localhost/test'), null);

  const envPolicy = parseEnvProxy({ HTTPS_PROXY: 'http://127.0.0.1:7897', NO_PROXY: 'localhost,.local' });
  assert.ok(envPolicy);
  assert.equal(resolveProxyForUrl(envPolicy, 'https://next.bgm.tv/p1/subjects/1/comments'), 'http://127.0.0.1:7897');
  assert.equal(resolveProxyForUrl(envPolicy, 'https://app.local/x'), null);

  const manager = new AutoProxyManager({ env: {}, readWinProxy: async () => parsed });
  const res = await manager.getDispatcher('https://api.bgm.tv/calendar');
  assert.equal(res.source, 'windows');
  assert.equal(res.proxyUrl, 'http://127.0.0.1:7890');
  await manager.close();
});

test('BBCode cleanup and field truncation produce clean text', () => {
  assert.equal(
    cleanBbcode('[b]神作[/b] [url=https://bgm.tv]链接[/url] [mask]剧透[/mask]'),
    '神作 链接 (https://bgm.tv) 剧透',
  );
  const cut = truncateText('abcdefghij', 5);
  assert.equal(cut.text, 'abcde…');
  assert.equal(cut.truncated, true);
});

test('compact mode exposes 6 aggregated tools and unifies all validation errors (including username)', async () => {
  const requests = [];
  const fakeClient = createMockClient(requests);
  const { server } = createBangumiServer({ client: fakeClient, mode: 'compact' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const mcpClient = new Client({ name: 'test-compact', version: '1.0.0' });

  await Promise.all([server.connect(serverTransport), mcpClient.connect(clientTransport)]);

  try {
    assert.equal(mcpClient.getInstructions(), COMPACT_INSTRUCTIONS);

    const list = await mcpClient.listTools();
    assert.equal(list.tools.length, COMPACT_TOOLS.length);
    assert.deepEqual(
      list.tools.map((t) => t.name).sort(),
      [...COMPACT_TOOLS].sort(),
    );

    // Unified username validation: 'a-b', '-', and '' all return INVALID_INPUT + hint (NOT -32602!)
    for (const badUsername of ['a-b', '-', '   ']) {
      const badUser = await mcpClient.callTool({
        name: 'get_user_collections',
        arguments: { username: badUsername },
      });
      assert.equal(badUser.isError, true);
      const errJson = JSON.parse(badUser.content[0].text);
      assert.equal(errJson.error.code, 'INVALID_INPUT');
      assert.ok(errJson.error.hint, `expected hint for username="${badUsername}"`);
    }

    // Cross-field validation: target='character' + career -> INVALID_INPUT + hint
    const badSearch = await mcpClient.callTool({
      name: 'search',
      arguments: { target: 'character', keyword: '素子', career: ['seiyu'] },
    });
    assert.equal(badSearch.isError, true);
    assert.equal(JSON.parse(badSearch.content[0].text).error.code, 'INVALID_INPUT');

    // Valid calls across all 6 tools
    const sRes = await mcpClient.callTool({
      name: 'search',
      arguments: { target: 'subject', keyword: '攻壳机动队', subject_type: 2, limit: 5 },
    });
    assert.equal(JSON.parse(sRes.content[0].text).data[0].id, 237);

    const bRes = await mcpClient.callTool({
      name: 'browse',
      arguments: { mode: 'calendar', weekday: 6, limit: 5 },
    });
    assert.equal(JSON.parse(bRes.content[0].text).days[0].subjects[0].id, 100);

    const dRes = await mcpClient.callTool({
      name: 'get_details',
      arguments: { entity: 'episode', id: 96821 },
    });
    assert.equal(JSON.parse(dRes.content[0].text).data.description, '剧场版正片');

    const relStaff = await mcpClient.callTool({
      name: 'get_relations',
      arguments: { source_type: 'subject', source_id: 237, kind: 'persons', filter_role: '导演' },
    });
    assert.equal(JSON.parse(relStaff.content[0].text).data[0].name, '押井守');

    const cRes = await mcpClient.callTool({
      name: 'get_subject_comments',
      arguments: { subject_id: 237, limit: 5 },
    });
    assert.equal(JSON.parse(cRes.content[0].text).data[0].comment, '经典赛博朋克');

    const uRes = await mcpClient.callTool({
      name: 'get_user_collections',
      arguments: { username: 'sai', limit: 5 },
    });
    assert.equal(JSON.parse(uRes.content[0].text).data[0].subjectId, 237);
  } finally {
    await mcpClient.close();
    await server.close();
    await fakeClient.close();
  }
});

test('full mode still exposes all 17 granular tools', async () => {
  const fakeClient = createMockClient();
  const { server } = createBangumiServer({ client: fakeClient, mode: 'full' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const mcpClient = new Client({ name: 'test-full', version: '1.0.0' });

  await Promise.all([server.connect(serverTransport), mcpClient.connect(clientTransport)]);
  try {
    assert.equal(mcpClient.getInstructions(), FULL_INSTRUCTIONS);
    const list = await mcpClient.listTools();
    assert.equal(list.tools.length, FULL_TOOLS.length);
  } finally {
    await mcpClient.close();
    await server.close();
    await fakeClient.close();
  }
});

test('single-file bundle runs without node_modules AND package strategy self-locates across custom profiles from os.homedir() cwd', async () => {
  const fakeDshHome = mkdtempSync(join(tmpdir(), 'bangumi-mcp-dsh-home-'));
  const installedBundleDir = join(
    fakeDshHome,
    'profiles',
    'my-custom-profile',
    'node_modules',
    'bangumi-mcp-lite',
    'bin',
  );
  mkdirSync(installedBundleDir, { recursive: true });
  copyFileSync(resolve('bin/server.mjs'), join(installedBundleDir, 'server.mjs'));

  // Launch from os.homedir() with zero node_modules in cwd!
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--input-type=module', '-e', PACKAGE_BOOTSTRAP_CODE, '--', '--mode=full'],
    cwd: homedir(),
    env: { ...process.env, DSH_HOME: fakeDshHome },
    stderr: 'pipe',
  });
  const client = new Client({ name: 'package-homedir-test', version: SERVER_VERSION });

  try {
    await client.connect(transport);
    assert.equal(client.getInstructions(), FULL_INSTRUCTIONS);
    const list = await client.listTools();
    assert.equal(list.tools.length, 17);
  } finally {
    await client.close();
  }

  // Verify cwd profile priority over desktop when DSH_PROFILE is unset
  const desktopBin = join(fakeDshHome, 'profiles', 'desktop', 'node_modules', 'bangumi-mcp-lite', 'bin');
  mkdirSync(desktopBin, { recursive: true });
  writeFileSync(join(desktopBin, 'server.mjs'), 'throw new Error("should not pick desktop over cwd profile");\n', 'utf8');
  const cwdProfileTransport = new StdioClientTransport({
    command: process.execPath,
    args: ['--input-type=module', '-e', PACKAGE_BOOTSTRAP_CODE],
    cwd: join(fakeDshHome, 'profiles', 'my-custom-profile'),
    env: { ...process.env, DSH_HOME: fakeDshHome, DSH_PROFILE: '' },
    stderr: 'pipe',
  });
  const cwdClient = new Client({ name: 'package-cwd-profile-test', version: SERVER_VERSION });
  try {
    await cwdClient.connect(cwdProfileTransport);
    assert.equal(cwdClient.getInstructions(), COMPACT_INSTRUCTIONS);
  } finally {
    await cwdClient.close();
    rmSync(fakeDshHome, { recursive: true, force: true });
  }

  // Verify bootstrap failure reports diagnostic stderr when neither profile nor package is installed
  const emptyDshHome = mkdtempSync(join(tmpdir(), 'bangumi-mcp-empty-dsh-'));
  try {
    const failed = spawnSync(process.execPath, ['--input-type=module', '-e', PACKAGE_BOOTSTRAP_CODE], {
      cwd: emptyDshHome,
      env: { ...process.env, DSH_HOME: emptyDshHome, DSH_PROFILE: '' },
      encoding: 'utf8',
    });
    assert.equal(failed.status, 1);
    assert.ok(failed.stderr.includes('bangumi-mcp bootstrap failed: bin/server.mjs not found'));
  } finally {
    rmSync(emptyDshHome, { recursive: true, force: true });
  }

  // Also verify direct `node bin/server.mjs` execution (npx / CLI path) starts once and reports injected version
  const directTransport = new StdioClientTransport({
    command: process.execPath,
    args: [resolve('bin/server.mjs')],
    stderr: 'pipe',
  });
  const directClient = new Client({ name: 'direct-bundle-test', version: SERVER_VERSION });
  try {
    await directClient.connect(directTransport);
    assert.equal(directClient.getServerVersion()?.version, SERVER_VERSION);
    assert.equal(directClient.getInstructions(), COMPACT_INSTRUCTIONS);
    const list = await directClient.listTools();
    assert.equal(list.tools.length, COMPACT_TOOLS.length);
  } finally {
    await directClient.close();
  }
});
