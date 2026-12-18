import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const [destination, revision, mode] = process.argv.slice(2);
const local = mode === '--local';
assert.ok(destination, 'Provide a staging checkout outside the application repository.');
assert.match(revision, /^[a-f0-9]{40}$/);
const repo = resolve(import.meta.dirname, '../../..');
const staging = resolve(destination);
assert.ok(staging !== repo && !staging.startsWith(repo + '\\') && !staging.startsWith(repo + '/'));
const source = join(repo, 'dist', 'lamthem');
const authConfig = await readFile(join(source, 'src', 'auth-config.js'), 'utf8');
assert.match(authConfig, /"mode":"sandbox"/, 'Build with LAMTHEM_AUTH_SANDBOX before packaging.');
const app = join(staging, 'lamthem');
await mkdir(app, { recursive: true });
await cp(source, app, { recursive: true });
await cp(join(import.meta.dirname, 'preview.mjs'), join(app, 'preview.mjs'));
const edit = async (name, transform) => {
  const path = join(app, name);
  await writeFile(path, transform(await readFile(path, 'utf8')));
};
await edit('src/auth-config.js', value => value.replace('/__lamthem-phase2', './__studio-jade'));
await edit('src/services/account-auth.js', value => value
  .replace('lamthem.sandbox.auth.v1', 'lamthem.jade.preview.auth.v1')
  .replace('lamthem.sandbox.oauth.v1', 'lamthem.jade.preview.oauth.v1'));
await edit('manifest.webmanifest', value => {
  const manifest = JSON.parse(value);
  manifest.id = local ? '/lamthem/' : '/lamthem-studio-jade-preview/lamthem/';
  manifest.name = 'Làm Thêm · Studio Jade thử nghiệm';
  manifest.short_name = 'Studio Jade thử';
  return JSON.stringify(manifest, null, 2);
});
await edit('index.html', value => value
  .replace("connect-src 'self' ws://127.0.0.1:*", "connect-src 'self'")
  .replace(/src="\.\/src\/account-app\.js[^"]+"/, 'src="./preview.mjs?v=' + revision.slice(0, 12) + '"')
  .replace('</head>', '<meta name="robots" content="noindex,nofollow"><link rel="stylesheet" href="./preview.css"></head>')
  .replace('</body>', '<aside class="jade-fixture-banner" aria-label="Chế độ thử nghiệm">Dữ liệu minh họa <a href="?persona=worker#/home">Người làm</a> <a href="?persona=requester#/messages">Người thuê</a></aside></body>'));
await writeFile(join(app, 'preview.css'), [
  '.jade-fixture-banner{position:fixed;z-index:3;inset:auto 0 var(--nav-inset);padding:0 12px;display:flex;align-items:center;justify-content:center;gap:14px;background:#005d50;color:white;font:600 12px var(--jade-font)}',
  '.jade-fixture-banner a{display:inline-flex;align-items:center;min-height:44px;color:white;text-underline-offset:3px}',
  '.screen{padding-block-end:calc(var(--nav-inset) + 60px)}',
].join('\n'));
await writeFile(join(staging, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><meta http-equiv="refresh" content="0;url=./lamthem/"><title>Làm Thêm · Studio Jade</title><a href="./lamthem/">Mở bản thử nghiệm Studio Jade</a></html>\n');
await writeFile(join(staging, 'release.json'), JSON.stringify({ source: 'ngpcao-spec/Home-ai', branch: local ? execFileSync('git', ['branch', '--show-current'], { cwd: repo, encoding: 'utf8' }).trim() : 'design/lamthem-studio-jade', sha: revision, fixture: true }, null, 2) + '\n');
await writeFile(join(staging, '.nojekyll'), '');
