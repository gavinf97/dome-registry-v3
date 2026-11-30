#!/usr/bin/env node
// Fails on dashes and stock phrases in text people read. See docs/writing/STYLE.md.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter((f) => /\.(md|html|ts|tsx|py|json|ya?ml|scss|hbs|txt|mjs)$/.test(f))
  .filter((f) => !/^(schema\/vendor|registry-copilot\/vendor|contracts\/)|package-lock\.json$|scripts\/check-copy\.mjs$/.test(f));

const everywhere = [[/[–—]|&[mn]dash;/, 'dash character']];
const prose = [
  [/\b(seamless(ly)?|effortless(ly)?|cutting[- ]edge|game[- ]chang|leverag(e|ing)|delve|robustly|empower(s|ing)?|unlock(s|ing)? the|elevate your|revolutioni[sz]|supercharge|at your fingertips|in today's)\b/i, 'stock phrase'],
  [/\b(it'?s|this is) not (just|only)\b/i, '"not just" construction'],
  [/[\u{1F300}-\u{1FAFF}✨]/u, 'emoji'],
];
let bad = 0;
for (const file of files) {
  const isProse = /\.(md|html|hbs)$/.test(file) && file !== 'docs/writing/STYLE.md';
  readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    for (const [re, why] of isProse ? [...everywhere, ...prose] : everywhere)
      if (re.test(line)) { bad++; console.error(`${file}:${i + 1}: ${why}`); }
  });
}
if (bad) process.exit(1);
console.log(`copy check: ok (${files.length} files)`);
