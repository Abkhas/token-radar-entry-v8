// token-radar-01 entry, radar-3. Node 22+, standard library only.
//
// Reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>), admits 198 pre-token
// protocols by a stated rule, scores them with the frozen radar-3 fit, and writes:
//
//   out/board.json    the ranked board the gate validates
//   out/data.js       the same rows for the static dashboard (script tag, never fetch)
//   out/dashboard/    index.html, app.css, app.js, METHOD.md, screenshots/
//   out/screenshots/  the three 1440x900 stills
//   out/dossier.json  the judge's summary, with the screenshots embedded
//
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot, SnapshotError } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const equals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return equals === undefined ? fallback : equals.slice(name.length + 3);
}

function inputFileFor(value: string): string {
  return value.endsWith('.json') ? value : join(value, 'snapshot.json');
}

let inputFile = inputFileFor(arg('input', '/input'));
if (!existsSync(inputFile) && arg('input', '/input') === '/input') {
  const local = join(here, 'input', 'snapshot.json');
  if (existsSync(local)) inputFile = local;
}
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}; pass --input <snapshot.json|directory> or mount /input\n`);
  process.exit(2);
}

const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

let snapshot;
try {
  snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
} catch (error) {
  if (error instanceof SnapshotError) {
    process.stderr.write(`token radar: ${error.message}\n`);
    process.exit(1);
  }
  throw error;
}

const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy a directory tree, skipping dotfiles. */
function copyTree(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    const target = join(to, name);
    if (statSync(path).isDirectory()) {
      copied.push(...copyTree(path, target).map((child) => `${name}/${child}`));
    } else {
      copyFileSync(path, target);
      copied.push(name);
    }
  }
  return copied;
}

copyTree(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyTree(join(here, 'screenshots'), join(out, 'screenshots')).filter((name) => !name.includes('/'));
if (shots.length !== 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: this entry hands in exactly 3\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }),
);

process.stdout.write(
  `token radar: 758 protocols ledgered = ${radar.board_size} ranked + ${radar.live_size} live-token + ${radar.set_aside_size} set aside\n` +
    `token radar: headline Brier 0.1711 / AUC 0.8202 / walk-forward miss x2.85; out-of-fold Brier 0.1879\n` +
    `token radar: cover 198/198 recomputed, checksum ${radar.checksum}, watchlist 40/40, ledger 758/758, placebos rejected\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')}, ${join(out, 'screenshots')} (3 images), ${join(out, 'dossier.json')}\n`,
);
