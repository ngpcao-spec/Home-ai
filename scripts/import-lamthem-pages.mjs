import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';

const source = new URL('https://ngpcao-spec.github.io/lamthem/');
const mount = '/Home-ai/lamthem/';
const backend = 'https://wuflcvfiixwgtwhnuolr.supabase.co';
const archiveLimit = 12 * 1024 * 1024;
const output = 'dist/lamthem';

async function download(name, version, limit) {
  const url = new URL(name, source);
  url.searchParams.set('v', version);
  const response = await fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(25000) });
  assert.ok(response.ok && response.body, `Làm Thêm ${name} returned HTTP ${response.status}`);
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    assert.ok(length <= limit, `Làm Thêm ${name} exceeds the expected size`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

const release = JSON.parse(await download('release.json', Date.now(), 8192));
assert.equal(release.repository, 'ngpcao-spec/lamthem');
assert.equal(release.mode, 'production');
assert.equal(release.path, '/lamthem/');
assert.equal(release.backend, backend);
assert.match(release.revision, /^[a-f0-9]{40}$/);
assert.equal(release.compatibility?.path, mount);
assert.match(release.compatibility.sha256, /^[a-f0-9]{64}$/);

const archive = await download('legacy-compatibility.json.gz', release.revision, archiveLimit);
assert.equal(createHash('sha256').update(archive).digest('hex'), release.compatibility.sha256,
  'Làm Thêm archive does not match its published checksum');
const packed = JSON.parse(gunzipSync(archive, { maxOutputLength: 3 * archiveLimit }));
assert.equal(packed.revision, release.revision);
assert.ok(Array.isArray(packed.files) && packed.files.length > 0 && packed.files.length <= 600);

const files = new Map();
for (const [path, content] of packed.files) {
  const safePath = /^(?:[A-Za-z0-9][A-Za-z0-9._-]*\/)*[A-Za-z0-9][A-Za-z0-9._-]*$/;
  assert.ok(path === '.nojekyll' || (typeof path === 'string' && safePath.test(path) && path.length <= 250));
  assert.ok(!files.has(path) && typeof content === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(content));
  files.set(path, Buffer.from(content, 'base64'));
}

const legacy = JSON.parse(files.get('release.json').toString());
assert.equal(legacy.repository, release.repository);
assert.equal(legacy.revision, release.revision);
assert.equal(legacy.mode, 'production');
assert.equal(legacy.path, mount);
assert.equal(legacy.backend, backend);
const manifest = JSON.parse(files.get('manifest.webmanifest').toString());
assert.equal(manifest.id, mount);
assert.equal(manifest.scope, './');
assert.equal(manifest.start_url, './');
assert.equal(manifest.display, 'standalone');
assert.ok(files.get('index.html')?.includes(backend) && files.get('admin/index.html')?.includes(backend));
assert.ok(files.get('push-state.js')?.includes("'lamthem-web-push-v1'"));
assert.ok(files.has('push-sw.js') && files.has('src/auth-config.js'));

await mkdir(output);
for (const [path, contents] of files) {
  const destination = join(output, path);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, contents, { flag: 'wx' });
}
console.log(`Mounted the Làm Thêm release ${release.revision} from ngpcao-spec/lamthem at ${mount}`);
