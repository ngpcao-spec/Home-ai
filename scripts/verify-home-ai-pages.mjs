import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

const site = new URL('https://ngpcao-spec.github.io/Home-ai/');
const rolloutBuild = '17c8b0363f7312d8e4a82e4ffcccc9dfa2bcc0d5';
const runtimeConfig = 'src/runtime-config.js';

async function fetchPublished(path) {
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  const response = await fetch(new URL(encodedPath, site), {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

function readBuildId(config) {
  const buildId = config.toString('utf8').match(/^\s*BUILD_ID:\s*"([a-f0-9]{40})",?\s*$/m)?.[1];
  if (!buildId) throw new Error('HOME AI build ID is missing or invalid');
  return buildId;
}

async function listHomeAiFiles(directory = '') {
  const entries = await readdir(join('dist', directory), { withFileTypes: true });
  const paths = [];
  for (const entry of entries) {
    const path = directory ? `${directory}/${entry.name}` : entry.name;
    if (path === 'lamthem') continue;
    if (entry.isDirectory()) paths.push(...await listHomeAiFiles(path));
    else if (entry.isFile()) paths.push(path);
    else throw new Error(`Unexpected HOME AI artifact type at ${path}`);
  }
  return paths;
}

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

const command = process.argv[2];
if (command !== 'build-id' && command !== 'compare') throw new Error('Expected build-id or compare');
const publishedBuild = readBuildId(await fetchPublished(runtimeConfig));
if (command === 'build-id') {
  console.log(publishedBuild);
} else {
  const localBuild = readBuildId(await readFile(join('dist', runtimeConfig)));
  if (localBuild !== publishedBuild) throw new Error('The published HOME AI build changed during preparation');
  const paths = await listHomeAiFiles();
  if (publishedBuild === rolloutBuild && paths.length !== 120) {
    throw new Error(`Expected the 120 published HOME AI files and found ${paths.length}`);
  }

  const differences = [];
  for (let start = 0; start < paths.length; start += 8) {
    await Promise.all(paths.slice(start, start + 8).map(async path => {
      const [local, published] = await Promise.all([readFile(join('dist', path)), fetchPublished(path)]);
      if (digest(local) !== digest(published)) differences.push(path);
    }));
  }
  if (differences.length) throw new Error(`Changed HOME AI files: ${differences.sort().join(', ')}`);
  console.log(`${paths.length} HOME AI files match the published site byte for byte`);
}
