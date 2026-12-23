// Lantern Wharf Kart Cup — hand-in program.
//
// Running this file stages the entry for the grader: the playable game and
// its screenshots are mirrored into the output directory, and a dossier
// describing both is written beside them. Everything is copied byte for
// byte in a fixed order, so two runs over the same tree agree exactly.

import { copyFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

// Where the entry lives, and where the grader expects to find it. Locally
// MAKEFUN_OUTPUT_DIR stands in for the grader's /output.
const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputRoot = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

// The limits this bounty grades against, handed to the dossier builder so
// it truncates and refuses exactly the way the gate will.
const gateCaps = {
  text_max_bytes: 160 * 1024,
  screenshots: { max: 4, max_bytes: 256 * 1024 },
  game_max_files: 993,
  game_max_bytes: 48 * 1024 * 1024,
  game_path_max_bytes: 1000,
} as const;

// A screenshot is only useful if the gate can read it, so check the cheap
// facts up front: how many there are, how heavy each one is, and whether
// its leading bytes really say JPEG or PNG.
function inspectScreenshots(shotsDir: string): string[] {
  const names = readdirSync(shotsDir)
    .filter((name) => !name.startsWith('.'))
    .sort();
  if (names.length < 3 || names.length > gateCaps.screenshots.max) {
    throw new Error(`expected 3 or 4 screenshots, found ${names.length}`);
  }
  for (const name of names) {
    const bytes = readFileSync(join(shotsDir, name));
    if (bytes.length > gateCaps.screenshots.max_bytes) {
      throw new Error(`screenshot ${name} is ${bytes.length} bytes, over the 256 KiB cap`);
    }
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isPng =
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    if (!isJpeg && !isPng) {
      throw new Error(`screenshot ${name} is neither a JPEG nor a PNG`);
    }
  }
  return names;
}

// Walk a directory depth-first, yielding file paths relative to it in
// sorted order. Sorting at every level keeps the copy order (and thus any
// timestamps or listings derived from it) stable between runs.
function* walkFiles(dir: string, base: string = dir): Generator<string> {
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name === b.name ? 0 : a.name < b.name ? -1 : 1,
  );
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walkFiles(full, base);
    } else if (entry.isFile()) {
      yield relative(base, full).split(sep).join('/');
    } else {
      throw new Error(`refusing to stage non-regular file ${full}`);
    }
  }
}

// Mirror one subtree of the repository into the output directory,
// creating parent folders as needed. Returns how many files landed.
function mirrorTree(subtree: string): number {
  const from = join(repoRoot, subtree);
  let copied = 0;
  for (const rel of walkFiles(from)) {
    const target = join(outputRoot, subtree, rel);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(from, rel), target);
    copied += 1;
  }
  return copied;
}

function main(): void {
  // Fail before touching the output if the screenshots are unusable.
  const shots = inspectScreenshots(join(repoRoot, 'screenshots'));
  if (!statSync(join(repoRoot, 'game', 'index.html')).isFile()) {
    throw new Error('game/index.html is missing');
  }

  mkdirSync(outputRoot, { recursive: true });
  const gameFiles = mirrorTree('game');
  const shotFiles = mirrorTree('screenshots');

  // The dossier is built from the repository tree itself; the gate rebuilds
  // it from the staged copy and compares byte for byte.
  const dossier = buildDossier(repoRoot, gateCaps);
  writeFileSync(join(outputRoot, 'dossier.json'), dossier);

  console.log(
    `staged ${gameFiles} game file(s), ${shotFiles} screenshot(s) ` +
      `(cover: ${shots[0]}), dossier.json ${dossier.length} bytes -> ${outputRoot}`,
  );
}

main();
