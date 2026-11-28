import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bundleEntry = resolve(REPO_ROOT, 'bin/server.mjs');
const pkgVersion = JSON.parse(readFileSync(resolve(REPO_ROOT, 'package.json'), 'utf8')).version;

async function callJson(client, name, args) {
  const res = await client.callTool({ name, arguments: args });
  assert.ok(Array.isArray(res.content) && res.content.length > 0, `${name} must return non-empty content`);
  const parsed = JSON.parse(res.content[0].text);
  return { isError: Boolean(res.isError), data: parsed };
}

async function main() {
  const transport = new StdioClientTransport({
    command: 'node',
    args: [bundleEntry],
    stderr: 'pipe',
  });
  transport.stderr?.on('data', (chunk) => {
    process.stderr.write(`[server stderr] ${chunk}`);
  });

  const client = new Client({ name: 'bangumi-mcp-bundle-live-verify', version: pkgVersion });
  await client.connect(transport);

  try {
    // 1. Handshake & instructions
    const instructions = client.getInstructions();
    assert.ok(instructions && instructions.includes('6 个聚合工具'), 'compact instructions missing');
    console.log(`[PASS] instructions received (${instructions.length} chars)`);

    // 2. tools/list == 6
    const { tools } = await client.listTools();
    assert.equal(tools.length, 6, `expected 6 compact tools, got ${tools.length}`);
    console.log(`[PASS] tools/list returned 6 tools: ${tools.map((t) => t.name).join(', ')}`);

    // 3. browse(calendar) & browse(catalog)
    const cal = await callJson(client, 'browse', { mode: 'calendar', weekday: 6, limit: 3 });
    assert.equal(cal.isError, false, JSON.stringify(cal.data));
    console.log(`[PASS] browse(calendar) -> weekday 6 has ${cal.data.days[0].total} items`);

    const cat = await callJson(client, 'browse', { mode: 'catalog', subject_type: 2, sort: 'rank', limit: 3 });
    assert.equal(cat.isError, false, JSON.stringify(cat.data));
    console.log(`[PASS] browse(catalog) -> rank #1: ${cat.data.data[0].nameCn || cat.data.data[0].name}`);

    // 4. search(subject / person / character)
    const sSubj = await callJson(client, 'search', { target: 'subject', keyword: '攻壳机动队', subject_type: 2, limit: 5 });
    assert.equal(sSubj.isError, false, JSON.stringify(sSubj.data));
    const subjectId = sSubj.data.data[0].id;
    console.log(`[PASS] search(subject) -> id=${subjectId} (${sSubj.data.data[0].nameCn || sSubj.data.data[0].name})`);

    const sPerson = await callJson(client, 'search', { target: 'person', keyword: '花泽香菜', career: ['seiyu'], limit: 3 });
    assert.equal(sPerson.isError, false, JSON.stringify(sPerson.data));
    const seiyuId = sPerson.data.data[0].id;
    console.log(`[PASS] search(person) -> id=${seiyuId} (${sPerson.data.data[0].name})`);

    const sChar = await callJson(client, 'search', { target: 'character', keyword: '草薙素子', limit: 3 });
    assert.equal(sChar.isError, false, JSON.stringify(sChar.data));
    const charId = sChar.data.data[0].id;
    console.log(`[PASS] search(character) -> id=${charId} (${sChar.data.data[0].name})`);

    // 5. get_relations (subject -> relations/characters/persons/episodes; person -> subjects/characters)
    const rRels = await callJson(client, 'get_relations', { source_type: 'subject', source_id: subjectId, kind: 'relations', limit: 5 });
    assert.equal(rRels.isError, false, JSON.stringify(rRels.data));
    const rChars = await callJson(client, 'get_relations', { source_type: 'subject', source_id: subjectId, kind: 'characters', limit: 5 });
    assert.equal(rChars.isError, false, JSON.stringify(rChars.data));
    const rStaff = await callJson(client, 'get_relations', { source_type: 'subject', source_id: subjectId, kind: 'persons', limit: 5 });
    assert.equal(rStaff.isError, false, JSON.stringify(rStaff.data));
    const staffId = rStaff.data.data[0].id;
    const rEps = await callJson(client, 'get_relations', { source_type: 'subject', source_id: subjectId, kind: 'episodes', limit: 5 });
    assert.equal(rEps.isError, false, JSON.stringify(rEps.data));
    const epId = rEps.data.data[0].id;
    const rPSubj = await callJson(client, 'get_relations', { source_type: 'person', source_id: staffId, kind: 'subjects', limit: 3 });
    assert.equal(rPSubj.isError, false, JSON.stringify(rPSubj.data));
    const rPChar = await callJson(client, 'get_relations', { source_type: 'person', source_id: seiyuId, kind: 'characters', limit: 3 });
    assert.equal(rPChar.isError, false, JSON.stringify(rPChar.data));
    console.log(
      `[PASS] get_relations(all 6 routes) -> rels=${rRels.data.page.total}, chars=${rChars.data.page.total}, staff=${rStaff.data.page.total}, eps=${rEps.data.page.total}, pSubj=${rPSubj.data.page.total}, pChar=${rPChar.data.page.total}`,
    );

    // 6. get_details (subject / person / character / episode)
    const dSubj = await callJson(client, 'get_details', {
      entity: 'subject',
      id: subjectId,
      include: ['summary', 'infobox', 'tagStats', 'ratingDistribution'],
    });
    assert.equal(dSubj.isError, false, JSON.stringify(dSubj.data));
    const dPerson = await callJson(client, 'get_details', { entity: 'person', id: seiyuId, include: ['summary', 'infobox'] });
    assert.equal(dPerson.isError, false, JSON.stringify(dPerson.data));
    const dChar = await callJson(client, 'get_details', { entity: 'character', id: charId, include: ['summary', 'infobox'] });
    assert.equal(dChar.isError, false, JSON.stringify(dChar.data));
    const dEp = await callJson(client, 'get_details', { entity: 'episode', id: epId });
    assert.equal(dEp.isError, false, JSON.stringify(dEp.data));
    console.log(
      `[PASS] get_details(all 4 entities) -> subject score=${dSubj.data.data.score}, person=${dPerson.data.data.name}, char=${dChar.data.data.name}, ep=${dEp.data.data.url}`,
    );

    // 7. get_subject_comments (next.bgm.tv/p1)
    const comments = await callJson(client, 'get_subject_comments', { subject_id: subjectId, limit: 3 });
    assert.equal(comments.isError, false, JSON.stringify(comments.data));
    console.log(`[PASS] get_subject_comments (p1) -> total=${comments.data.page.total}`);

    // 8. get_user_collections
    const coll = await callJson(client, 'get_user_collections', { username: 'sai', subject_type: 2, limit: 3 });
    assert.equal(coll.isError, false, JSON.stringify(coll.data));
    console.log(`[PASS] get_user_collections(sai) -> total=${coll.data.page.total}`);

    // 9. Error paths (cross-field validation + 404)
    const invalidCombo = await callJson(client, 'get_relations', { source_type: 'person', source_id: seiyuId, kind: 'episodes' });
    assert.equal(invalidCombo.isError, true);
    assert.equal(invalidCombo.data.error.code, 'INVALID_INPUT');
    const notFound = await callJson(client, 'get_details', { entity: 'subject', id: 999999999 });
    assert.equal(notFound.isError, true);
    assert.equal(notFound.data.error.code, 'BGM_NOT_FOUND');
    console.log(`[PASS] error paths -> INVALID_INPUT & BGM_NOT_FOUND`);

    console.log('\nSINGLE-FILE BUNDLE + 6 COMPACT TOOLS LIVE-VERIFIED SUCCESSFULLY!');
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error('[FAIL]', err);
  process.exitCode = 1;
});
