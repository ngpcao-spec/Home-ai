import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';

const [destination, revision, ...options] = process.argv.slice(2);
const local = options.includes('--local');
const glassComplete = options.includes('--glass-complet');
const glassV2 = glassComplete || options.includes('--glass-v2');
const glass = glassV2 || options.includes('--glass');
const namespace = glassComplete ? 'lamthem.jade.glass.complet.preview.'
  : glassV2 ? 'lamthem.jade.glass.v2.preview.' : glass ? 'lamthem.jade.glass.preview.' : 'lamthem.jade.preview.';
const label = glassComplete ? 'Studio Jade Glass · bản đầy đủ'
  : glassV2 ? 'Studio Jade Glass V2' : glass ? 'Studio Jade Glass' : 'Studio Jade';
const route = glassComplete ? 'studio-jade-glass-complet/'
  : glassV2 ? 'studio-jade-glass-v2/' : glass ? 'studio-jade-glass/' : '';
const publicScope = '/lamthem-studio-jade-preview/' + route + 'lamthem/';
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
await cp(source, app, {
  recursive: true,
  filter: entry => {
    const path = relative(source, entry).split(sep).join('/');
    return !glass || (path !== 'admin' && path !== 'src/admin');
  },
});
await cp(join(import.meta.dirname, 'preview.mjs'), join(app, 'preview.mjs'));
const edit = async (name, transform) => {
  const path = join(app, name);
  await writeFile(path, transform(await readFile(path, 'utf8')));
};
await edit('src/auth-config.js', value => value.replace('/__lamthem-phase2', './__studio-jade'));
await edit('src/services/account-auth.js', value => value
  .replace('lamthem.sandbox.auth.v1', namespace + 'auth.v1')
  .replace('lamthem.sandbox.oauth.v1', namespace + 'oauth.v1'));
if (glass) {
  await edit('preview.mjs', value => value.replaceAll('lamthem.jade.preview.', namespace));
  await edit('push-state.js', value => value.replace('lamthem-web-push-v1', namespace + 'push.v1'));
  await edit('src/domain/worker-registration.js', value => value.replace('lamthem.worker-registration.v1.', namespace + 'registration.v1.'));
  await edit('src/screens/incoming-offer.js', value => value.replace('lamthem-offer-sound:', namespace + 'offer-sound:'));
  await edit('src/services/pwa-oauth.js', value => value.replace('lamthem.google-window.v1', namespace + 'google-window.v1'));
}
await edit('manifest.webmanifest', value => {
  const manifest = JSON.parse(value);
  manifest.id = local ? '/lamthem/' : publicScope;
  manifest.name = 'Làm Thêm · ' + label + ' thử nghiệm';
  manifest.short_name = glass ? 'Jade Glass thử' : 'Studio Jade thử';
  return JSON.stringify(manifest, null, 2);
});
const fixtureControls = '<aside class="jade-fixture-banner" aria-label="Chế độ thử nghiệm">Dữ liệu minh họa <a href="?persona=worker#/home">Người làm</a> <a href="?persona=requester#/home">Người thuê</a></aside>';
const fixtureTarget = glass && !glassV2 ? '<main class="shell screen"' : '</body>';
await edit('index.html', value => value
  .replace("connect-src 'self' ws://127.0.0.1:*", "connect-src 'self'")
  .replace(/src="\.\/src\/account-app\.js[^"]+"/, 'src="./preview.mjs?v=' + revision.slice(0, 12) + '"')
  .replace('</head>', '<meta name="robots" content="noindex,nofollow"><link rel="stylesheet" href="./preview.css"></head>')
  .replace(fixtureTarget, fixtureControls + fixtureTarget));
await writeFile(join(app, 'preview.css'), [
  '.jade-fixture-banner{position:fixed;z-index:3;inset:auto 0 var(--nav-inset);padding:0 12px;display:flex;align-items:center;justify-content:center;gap:14px;background:#005d50;color:white;font:600 12px var(--jade-font)}',
  '.jade-fixture-banner a{display:inline-flex;align-items:center;min-height:44px;color:white;text-underline-offset:3px}',
  '.screen{padding-block-end:calc(var(--nav-inset) + 60px)}',
  glass ? [
    '.jade-fixture-banner{position:static;inline-size:fit-content;max-inline-size:calc(100% - 16px);margin:0 auto 12px;border-radius:999px;background:#F7FCF9;color:#005D50;border:1px solid #CCE4DA}',
    '.jade-fixture-banner a{color:#005D50}.screen{padding-block-end:calc(var(--nav-inset) + 22px)}',
    '@media(min-width:980px){.jade-fixture-banner{position:absolute;inset:calc(15px + env(safe-area-inset-top, 0px)) 0 auto;margin:0 auto}}',
  ].join('\n') : '',
  glassV2 ? '.jade-fixture-banner{position:static;z-index:auto;inset:auto;margin:0 auto calc(var(--nav-inset) + 18px)}' : '',
].join('\n'));
await writeFile(join(staging, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><meta http-equiv="refresh" content="0;url=./lamthem/"><title>Làm Thêm · ' + label + '</title><a href="./lamthem/">Mở bản thử nghiệm ' + label + '</a></html>\n');
const branch = local ? execFileSync('git', ['branch', '--show-current'], { cwd: repo, encoding: 'utf8' }).trim()
  : glassComplete ? 'design/lamthem-studio-jade-glass-complet'
  : glassV2 ? 'design/lamthem-studio-jade-glass-v2' : glass ? 'design/lamthem-studio-jade-glass' : 'design/lamthem-studio-jade';
await writeFile(join(staging, 'release.json'), JSON.stringify({ source: 'ngpcao-spec/Home-ai', branch, sha: revision, fixture: true }, null, 2) + '\n');
await writeFile(join(staging, '.nojekyll'), '');
