// Golden Hour Derby — the program that hands the game in.
// It copies game/ and screenshots/ from beside this file to /output and
// writes /output/dossier.json with buildDossier from vendor/makefun-game.ts.
// Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Node 22, standard library only; no network, no writes outside /output.
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Walk a tree once and report its shape: entries, bytes, long paths, links.
function walkTree(root: string): { entries: number; bytes: number; badPaths: string[]; links: string[] } {
  let entries = 0; let bytes = 0;
  const badPaths: string[] = []; const links: string[] = [];
  const stack = [''];
  while (stack.length > 0) {
    const rel = stack.pop()!;
    const dir = rel === '' ? root : join(root, rel);
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      entries += 1;
      const path = rel === '' ? entry.name : `${rel}/${entry.name}`;
      if (Buffer.byteLength(path) > 1000) badPaths.push(path);
      const full = join(dir, entry.name);
      if (entry.isDirectory()) stack.push(path);
      else if (entry.isFile()) bytes += lstatSync(full).size;
      else links.push(path);
    }
  }
  return { entries, bytes, badPaths, links };
}

function preflight(): string[] {
  const problems: string[] = [];
  const gameDir = join(here, 'game');
  if (!existsSync(join(gameDir, 'index.html'))) problems.push('game/index.html is missing');
  const tree = walkTree(gameDir);
  if (tree.entries > 993) problems.push(`game/ holds ${tree.entries} entries (max 993)`);
  if (tree.bytes > 48 * 1024 * 1024) problems.push(`game/ is ${tree.bytes} bytes (max 48 MiB)`);
  for (const p of tree.badPaths.slice(0, 3)) problems.push(`game/${p} is over 1000 bytes as a path`);
  for (const p of tree.links.slice(0, 3)) problems.push(`game/${p} is a link, not a plain file`);
  const shotsDir = join(here, 'screenshots');
  if (!existsSync(shotsDir)) problems.push('screenshots/ is missing');
  else {
    const files = readdirSync(shotsDir).filter((n) => !n.startsWith('.'));
    if (files.length < 3 || files.length > 4) problems.push(`screenshots/ holds ${files.length} images (need 3 or 4)`);
    for (const name of files) {
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) problems.push(`screenshots/${name} has a bad name`);
      const size = lstatSync(join(shotsDir, name)).size;
      if (size > 256 * 1024) problems.push(`screenshots/${name} is ${size} bytes (max 256 KiB)`);
    }
  }
  return problems;
}

const problems = preflight();
if (problems.length > 0) {
  console.error('main.ts: refusing to hand in:\n' + problems.map((p) => '  ' + p).join('\n'));
  process.exitCode = 1;
} else {
  mkdirSync(out, { recursive: true });
  cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
  mkdirSync(join(out, 'screenshots'), { recursive: true });
  if (existsSync(join(here, 'screenshots'))) cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
  const caps = {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
    game_path_max_bytes: 1000,
  };
  try {
    writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
    console.log('dossier.json written');
  } catch (err) {
    if (err instanceof DossierError) {
      console.error(`main.ts: buildDossier refused the entry: ${err.message}`);
      process.exitCode = 1;
    } else throw err;
  }
}
