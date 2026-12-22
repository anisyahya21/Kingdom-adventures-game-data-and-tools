import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { runInNewContext } from 'node:vm';
import { assetVersion, STATIC_DIRECTORIES, versionStaticAssets } from './version-static-assets.mjs';

function execute(file, globals = {}) {
  const source = readFileSync(file, 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  runInNewContext(code, { exports, ...globals });
  return exports;
}
const { createResourceCache } = execute('src/lib/resource-cache.ts');
let loads = 0;
const cached = createResourceCache(2);
const load = async () => ++loads;
assert.deepEqual(await Promise.all([cached('a', load), cached('a', load)]), [1, 1]);
await cached('b', load); await cached('c', load); await cached('a', load);
assert.equal(loads, 4, 'entry bound evicts oldest resource');
await assert.rejects(cached('failure', async () => { throw Error('offline'); }));
assert.equal(await cached('failure', async () => 'recovered'), 'recovered');
const optional = createResourceCache(4, value => value.status === 404 || value.status === 200);
let optionalLoads = 0;
await optional('missing', async () => { optionalLoads++; return {status:404}; });
await optional('missing', async () => { optionalLoads++; return {status:404}; });
assert.equal(optionalLoads, 1, 'confirmed static misses are reused');
await optional('temporary', async () => ({status:503}));
assert.equal((await optional('temporary', async () => ({status:200}))).status, 200, 'temporary HTTP failures can retry');

let fetches = 0, complete;
const { requestSession } = execute('src/lib/session-request.ts', {
  fetch: (_url, options) => {
    assert.equal(options.cache, 'no-store'); assert.equal(options.credentials, 'include');
    fetches++; return new Promise(resolve => { complete = resolve; });
  },
});
const a = requestSession('/session'), b = requestSession('/session');
assert.equal(fetches, 1);
complete(new Response(JSON.stringify({ authenticated: true })));
const responses = await Promise.all([a, b]);
assert.equal((await responses[0].json()).authenticated, true);
assert.equal((await responses[1].json()).authenticated, true, 'bodies are independently readable');
const fresh = requestSession('/session');
assert.equal(fetches, 2, 'completed sessions are not cached');
complete(new Response(JSON.stringify({ authenticated: false })));
assert.equal((await (await fresh).json()).authenticated, false);

const fixture = mkdtempSync(path.join(tmpdir(), 'ka-version-check-'));
try {
  for (const dir of STATIC_DIRECTORIES) {
    mkdirSync(path.join(fixture, dir)); writeFileSync(path.join(fixture, dir, 'a.png'), 'original');
  }
  writeFileSync(path.join(fixture, 'website_icons/preview.html'),
    '<img src="equipment/a.png"><img class="thumb" src="items/Storage_(Grass).png"><script>fetch("/ka-api/ka/shared")</script>');
  const first = await assetVersion(fixture);
  assert.equal(await assetVersion(fixture), first);
  writeFileSync(path.join(fixture, 'world-assets/a.png'), 'updated');
  assert.notEqual(await assetVersion(fixture), first, 'asset edits change URL version');
  const plugin = versionStaticAssets();
  plugin.configResolved({publicDir: fixture, root: fixture, build:{outDir:'out'}});
  await plugin.buildStart();
  const result = plugin.renderChunk('const a="/world-assets/a.png",b="/ka-api/auth/session",c=`${base}website_icons/a.png`;');
  assert.match(result.code, /\/static-v\/[a-f0-9]+\/world-assets\/a.png/);
  assert.match(result.code, /\$\{base\}static-v\/[a-f0-9]+\/website_icons/);
  assert.ok(result.code.includes('/ka-api/auth/session'));
  await plugin.closeBundle();

  for (const dir of ['brand', 'homepage-artwork', 'icons', 'gacha/job-portraits', 'Images']) {
    mkdirSync(path.join(fixture, dir), { recursive: true });
    writeFileSync(path.join(fixture, dir, 'a.png'), 'original');
  }
  const thumb = 'Images/world-map-v2-thumbnail.jpg';
  writeFileSync(path.join(fixture, thumb), 'map');
  const art = versionStaticAssets({ artwork: true });
  art.configResolved({publicDir: fixture, root: fixture, build:{outDir:'out'}});
  await art.buildStart();
  const unchanged = ['https://example.com/icons/a.png', '/nested/icons/a.png', '/api/session',
    '/ka-api/auth/session', '/dps-coverage/19.json', '/event-reminder-sw.js'];
  assert.equal(art.renderChunk(JSON.stringify(unchanged)), null);
  const files = ['brand/a.png', 'homepage-artwork/a.png', 'icons/a.png', 'gacha/job-portraits/a.png', thumb];
  const urls = () => JSON.parse(art.renderChunk(JSON.stringify(files.map(file => '/' + file))).code);
  const firstUrls = urls();
  assert.equal(art.transformIndexHtml('<link href="/brand/a.png">'), `<link href="${firstUrls[0]}">`);
  await art.closeBundle();
  const preview = readFileSync(path.join(fixture, 'out/icon-library-preview.html'), 'utf8');
  assert.equal(preview.match(/loading="lazy" decoding="async" src="\/static-v\/[a-f0-9]{20}\/website_icons\//g)?.length, 2);
  assert.ok(preview.includes('fetch("/ka-api/ka/shared")'));
  for (const [i, url] of firstUrls.entries()) {
    assert.match(url, /^\/static-v\/[a-f0-9]{20}\//);
    assert.deepEqual(readFileSync(path.join(fixture, 'out', url)), readFileSync(path.join(fixture, files[i])));
  }
  writeFileSync(path.join(fixture, 'icons/a.png'), 'changed');
  await art.buildStart();
  assert.notEqual(urls()[2], firstUrls[2]);
  assert.equal(art.renderChunk('"/world-assets/a.png"').code, result.code.match(/"[^"]+world-assets\/a.png"/)[0]);
} finally { rmSync(fixture, { recursive: true, force: true }); }

const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
const wasm = config.headers.find(rule => rule.source.endsWith('.wasm'));
const digest = createHash('sha256').update(readFileSync('public' + wasm.source)).digest('hex');
assert.equal(wasm.source, `/dps-${digest.slice(0, 12)}.wasm`);
assert.ok(wasm.headers.some(header => header.key === 'Cache-Control' && header.value.includes('immutable')));
assert.ok(readFileSync('src/workers/dps-comparison.worker.ts', 'utf8').includes(wasm.source.slice(1)));
console.log(JSON.stringify({ outcome:'PASS', checks:['bounded map reuse','failed-load retry','concurrent session deduplication','fresh later sessions','content version changes','static URL transformation and copying','API URLs untouched'] }));
