#!/usr/bin/env node
// Keeps schema/vendor in step with the pinned dome-schema commit.
// Usage: schema-sync.mjs check | remote | update --commit <sha> [--write]
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const lockPath = join(root, 'schema', 'dome-schema.lock.json');
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
const vendorDir = join(root, 'schema', 'vendor', `v${lock.version}`);
const rawUrl = (ref, file) =>
  `https://raw.githubusercontent.com/${lock.repository}/${ref}/${lock.path}/${file}`;

async function fetchFile(ref, file) {
  const res = await fetch(rawUrl(ref, file), { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${file} at ${ref}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

function check() {
  const problems = [];
  const onDisk = new Set(readdirSync(vendorDir));
  for (const [file, want] of Object.entries(lock.files)) {
    if (!onDisk.delete(file)) problems.push(`missing: ${file}`);
    else if (sha256(readFileSync(join(vendorDir, file))) !== want) problems.push(`changed: ${file}`);
  }
  for (const extra of onDisk) problems.push(`not in lock: ${extra}`);
  return problems;
}

async function remote(ref) {
  const problems = [];
  for (const [file, want] of Object.entries(lock.files)) {
    const got = sha256(await fetchFile(ref, file));
    if (got !== want) problems.push(`differs at ${ref}: ${file}`);
  }
  return problems;
}

function finish(label, problems) {
  if (problems.length) {
    console.error(`${label}: ${problems.length} problem(s)`);
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
  console.log(`${label}: ok`);
}

const [mode = 'check', ...args] = process.argv.slice(2);
if (mode === 'check') {
  finish(`vendored schema v${lock.version}`, check());
} else if (mode === 'remote') {
  finish('vendored copy', check());
  finish(`pinned commit ${lock.commit.slice(0, 12)}`, await remote(lock.commit));
  finish('upstream main', await remote('main'));
} else if (mode === 'update') {
  const commit = args[args.indexOf('--commit') + 1];
  if (!args.includes('--commit') || !/^[0-9a-f]{40}$/.test(commit ?? ''))
    throw new Error('update needs --commit <full 40 character sha>');
  const files = {};
  const bodies = {};
  for (const file of Object.keys(lock.files)) {
    bodies[file] = await fetchFile(commit, file);
    files[file] = sha256(bodies[file]);
    console.log(`${files[file] === lock.files[file] ? 'same   ' : 'CHANGED'} ${file}`);
  }
  if (!args.includes('--write')) {
    console.log('Dry run. Add --write to apply.');
  } else {
    mkdirSync(vendorDir, { recursive: true });
    for (const [f, b] of Object.entries(bodies)) writeFileSync(join(vendorDir, f), b);
    writeFileSync(lockPath, JSON.stringify({ ...lock, commit, files }, null, 2) + '\n');
    console.log('Updated.');
  }
} else {
  throw new Error(`unknown mode: ${mode}`);
}
