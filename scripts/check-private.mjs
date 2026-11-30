#!/usr/bin/env node
// Fails on private addresses, home paths and personal email addresses in tracked files.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter((f) => f && !/\.(png|jpg|webp|woff2|ico|pdf)$|package-lock\.json$|scripts\/check-private\.mjs$|^schema\/vendor\//.test(f));
const rules = [
  [/\/home\/(?!node\b|nonroot\b|app\b)[a-z][a-z0-9_-]+\//, 'absolute home path'],
  [/\b(10\.\d{1,3}|172\.(1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}\b/, 'private address'],
  [/mongodb(\+srv)?:\/\/[^\s/'"`]*:[^\s/'"`]*@/, 'database credentials in a URI'],
  [/[A-Za-z0-9._%+-]+@(?!example\.|localhost|.*\.invalid)[A-Za-z0-9-]+\.(com|org|net|it|eu|ie|uk|ch|de|fr|es)\b/, 'email address'],
];
// Our own pinned Docker range and the ranges the egress proxy must block are the only exceptions.
const allowed = [/git@github\.com:/, /192\.168\.238\./, /^\s*(#|\/\/).*blocked range/, /BLOCKED_RANGE/];
let bad = 0;
for (const file of files)
  readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    if (allowed.some((re) => re.test(line))) return;
    for (const [re, why] of rules) if (re.test(line)) { bad++; console.error(`${file}:${i + 1}: ${why}`); }
  });
if (bad) process.exit(1);
console.log(`private data check: ok (${files.length} files)`);
