#!/usr/bin/env node
// Publish a new version from your computer: asks for release notes, then starts the
// "Publish update" GitHub workflow (the build runs in the cloud). Needs the GitHub CLI: https://cli.github.com
import { createInterface } from 'node:readline/promises';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const rl = createInterface({ input: process.stdin, output: process.stdout });
const version = JSON.parse(readFileSync(new URL('../version.json', import.meta.url), 'utf8'));
console.log(`\nפרסום גרסה ${version.versionName} (nativeVersion ${version.nativeVersion})\n`);
const he = (await rl.question('מה חדש (עברית): ')).trim();
if (!he) { console.log('צריך לכתוב הערות שחרור.'); process.exit(1); }
const en = (await rl.question("What's new (English, Enter to skip): ")).trim();
const req = (await rl.question('עדכון חובה? (y/N): ')).trim().toLowerCase() === 'y';
const notify = (await rl.question('לשלוח התראה לכל השחקנים? (Y/n): ')).trim().toLowerCase() !== 'n';
rl.close();

execFileSync('gh', ['workflow', 'run', 'publish-update.yml',
  '-f', `notes_he=${he}`, '-f', `notes_en=${en}`, '-f', `required=${req}`, '-f', `notify=${notify}`], { stdio: 'inherit' });
console.log('\n✓ הפרסום התחיל. אפשר לעקוב כאן (לוקח כ-5 דקות):');
execFileSync('gh', ['run', 'list', '--workflow=publish-update.yml', '-L', '1'], { stdio: 'inherit' });
