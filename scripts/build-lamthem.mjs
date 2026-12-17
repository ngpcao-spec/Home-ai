import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { relative, sep } from 'node:path';

const project = 'eaoefvnpqymngiwiwuff';
const productionUrl = `https://${project}.supabase.co`;
const demoOnly = new Set([
  'src/app.js',
  'src/mock',
  'src/screens/sheets.js',
  'src/services/demo-store.js',
  'src/services/search-preview.js',
]);

export function isLamThemPublicKey(key) {
  if (/^sb_publishable_[A-Za-z0-9_-]{12,}$/.test(key)) return true;
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key)) return false;
  try {
    const claim = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8'));
    return claim.role === 'anon' && claim.ref === project;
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

  await cp('lamthem', root, {
    recursive: true,
    filter: source => {
      const path = relative('lamthem', source).split(sep).join('/');
      return !demoOnly.has(path) && !path.endsWith('.webp');
    },
  });
  await mkdir(`${root}/vendor`, { recursive: true });
  await cp('node_modules/@supabase/supabase-js/dist/umd/supabase.js', `${root}/vendor/supabase.js`);
  await writeFile(`${root}/src/auth-config.js`, `export default Object.freeze(${JSON.stringify(config)});\n`);

  const index = `${root}/index.html`;
  const html = await readFile(index, 'utf8');
  const connections = config.mode === 'auth' ? config.url + ' ' + config.url.replace(/^https:/, 'wss:') : "'self'";
  const images = config.mode === 'auth'
    ? "'self' https://lh3.googleusercontent.com https://lh4.googleusercontent.com https://lh5.googleusercontent.com https://lh6.googleusercontent.com"
    : "'self'";
  await writeFile(index, html
    .replace("connect-src 'none'", `connect-src ${connections}; img-src ${images}`)
    .replace('<script type="module" src="./src/app.js"></script>',
      '<script defer src="./vendor/supabase.js"></script>\n  <script type="module" src="./src/account-app.js"></script>'));
}
