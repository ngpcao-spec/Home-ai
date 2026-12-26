import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { relative, resolve, sep, toNamespacedPath } from 'node:path';

const project = 'eaoefvnpqymngiwiwuff';
const productionUrl = `https://${project}.supabase.co`;
const demoOnly = new Set([
  'src/app.js',
  'src/mock',
  'src/screens/sheets.js',
  'src/services/demo-store.js',
  'src/services/search-preview.js',
]);

export function isLamThemPublicKey(key, expectedProject = project) {
  if (/^sb_publishable_[A-Za-z0-9_-]{12,}$/.test(key)) return true;
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key)) return false;
  try {
    const claim = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8'));
    return claim.role === 'anon' && claim.ref === expectedProject;
  } catch {
    return false;
  }
}

export function lamThemBuildConfig(env) {
  const modes = [
    ['demo', env.LAMTHEM_DEMO],
    ['auth', env.LAMTHEM_AUTH],
    ['sandbox', env.LAMTHEM_AUTH_SANDBOX],
  ].filter(([, value]) => value === 'true');

  if (modes.length > 1) throw new Error('Select only one Làm Thêm build mode.');
  const mode = modes[0]?.[0];
  if (mode === 'auth') {
    const isolatedProject = env.LAMTHEM_PRODUCTION_PROJECT_REF?.trim() ?? '';
    const isolatedKey = env.LAMTHEM_PRODUCTION_PUBLISHABLE_KEY?.trim() ?? '';
    if (isolatedProject || isolatedKey) {
      if (!/^[a-z][a-z0-9]{19}$/.test(isolatedProject) || isolatedProject === project
          || !isLamThemPublicKey(isolatedKey, isolatedProject)) {
        throw new Error('Làm Thêm requires a dedicated project reference and its public key.');
      }
      return { mode, url: `https://${isolatedProject}.supabase.co`, key: isolatedKey, authNamespace: isolatedProject };
    }
    const key = env.LAMTHEM_SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
    if (!isLamThemPublicKey(key)) throw new Error('Làm Thêm requires a valid publishable or project anon key.');
    return { mode, url: productionUrl, key };
  }
  if (mode === 'sandbox') {
    return { mode, url: '/__lamthem-phase2', key: 'sb_publishable_lamthem_sandbox_fixture' };
  }
  return mode ? { mode } : null;
}

export async function buildLamThem(config) {
  if (!config) return;
  const root = 'dist/lamthem';
  if (config.mode === 'demo') {
    await cp('lamthem', root, { recursive: true });
    return;
  }

  const appPath = toNamespacedPath(resolve('lamthem'));
  await cp('lamthem', root, {
    recursive: true,
    filter: source => {
      const path = relative(appPath, toNamespacedPath(resolve(source))).split(sep).join('/');
      return !demoOnly.has(path) && (!path.endsWith('.webp') || path.startsWith('assets/studio-jade/'));
    },
  });
  await mkdir(`${root}/vendor`, { recursive: true });
  await cp('node_modules/@supabase/supabase-js/dist/umd/supabase.js', `${root}/vendor/supabase.js`);
  await writeFile(`${root}/src/auth-config.js`, `export default Object.freeze(${JSON.stringify(config)});\n`);

  // Keep the entry point and all relative module imports on the same release in browser caches.
  const moduleNames = (await readdir(`${root}/src`, { recursive: true }))
    .map(name => name.split(sep).join('/')).filter(name => name.endsWith('.js')).sort();
  const modules = await Promise.all(moduleNames.map(name => readFile(`${root}/src/${name}`, 'utf8')));
  const stylesheets = await Promise.all(['styles.css', 'jade-tokens.css', 'studio-jade.css']
    .map(name => readFile(`${root}/src/${name}`, 'utf8')));
  const cacheKey = createHash('sha256').update(JSON.stringify([moduleNames, modules, ...stylesheets])).digest('hex').slice(0, 16);
  const cacheQuery = `?v=${cacheKey}`;
  // The first CSS rule remains the viewport rule used by the mobile keyboard handler.
  await writeFile(`${root}/src/styles.css`, stylesheets.join('\n'));
  await Promise.all(moduleNames.map((name, index) => writeFile(`${root}/src/${name}`,
    modules[index].replace(/(\b(?:from\s+|import(?:\s+|\())['"])(\.\.?\/[^'"?\s]+\.js)(['"])/g, `$1$2${cacheQuery}$3`))));

  const versionStyles = html => html
    .replace(/^[ \t]*<link rel="stylesheet" href="\.\/src\/(?:jade-tokens|studio-jade)\.css">\r?\n/gm, '')
    .replace('./src/styles.css', `./src/styles.css${cacheQuery}`);
  const privacyPage = `${root}/estimation-trajet.html`;
  await writeFile(privacyPage, versionStyles(await readFile(privacyPage, 'utf8')));
  const index = `${root}/index.html`;
  const html = await readFile(index, 'utf8');
  const connections = config.mode === 'auth' ? config.url + ' ' + config.url.replace(/^https:/, 'wss:') : "'self' ws://127.0.0.1:*";
  const images = config.mode === 'auth'
    ? "'self' blob: https://lh3.googleusercontent.com https://lh4.googleusercontent.com https://lh5.googleusercontent.com https://lh6.googleusercontent.com"
    : "'self' blob:";
  await writeFile(index, versionStyles(html)
    .replace("connect-src 'none'", `connect-src ${connections}; img-src ${images}`)
    .replace('<script type="module" src="./src/app.js"></script>',
      `<script defer src="./vendor/supabase.js"></script>\n  <script type="module" src="./src/account-app.js${cacheQuery}"></script>`));

  const adminIndex = `${root}/admin/index.html`;
  const adminHtml = await readFile(adminIndex, 'utf8');
  const adminCss = await readFile(`${root}/admin/admin.css`, 'utf8');
  const adminCssKey = createHash('sha256').update(adminCss).digest('hex').slice(0, 16);
  await writeFile(adminIndex, adminHtml
    .replace("connect-src 'none'", `connect-src ${connections}; img-src 'self' blob:`)
    .replace('../src/jade-tokens.css', `../src/jade-tokens.css${cacheQuery}`)
    .replace('./admin.css', `./admin.css?v=${adminCssKey}`)
    .replace('../src/admin/main.js', `../src/admin/main.js${cacheQuery}`));
}
