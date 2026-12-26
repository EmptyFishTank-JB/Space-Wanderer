// The files a packaged build carries: what the game page loads, and nothing else (no docs, tests, tools, proposals, concept art, dev pages).
//   node electron/build-files.mjs            print the list (one path per line) and its size
//   node electron/build-files.mjs --stage    copy the list into electron/stage/game/ (electron-builder packs that as resources/game)
//   SW_DEV_PAGES=1 ...                       also carry dev/ (the developer menu's pages)
// The list = precache-manifest.js (what the installed app keeps offline: index.html, manifest, icons, src/, data/, dev/, proposals/)
// minus dev/ and proposals/ (developer pages and delivered-score proposals the game never loads), plus the assets the game fetches
// lazily and the manifest doesn't hold (assets/ is "loaded only when used"). Run `node tools/sw-manifest.mjs` first if the game's files changed.
import { readFileSync, readdirSync, statSync, mkdirSync, copyFileSync, rmSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
/** Lazily fetched assets: folders (all files) and single files under assets/ the game's code names (src/main.js, src/flight/trackside.js). */
export const LAZY_ASSETS = [
  'assets/props/trackside/', // the trackside kit (KIT_URL in src/flight/trackside.js)
  'assets/models/harbor-run/course.json', // the harbor-run water course (src/main.js)
  'assets/racing/tube/track.json', // the Blender-made tube track (src/main.js)
  'assets/flora/', // the flora's meshes and atlas, and the owner's own plants (src/flight/flora-assets.js)
  'build-info.json', // the commit a CI build was made from (the in-game benchmark's report reads it; absent from a checkout)
];
export const DEV_PREFIXES = ['dev/', 'proposals/'];

const walk = (rel, out) => {
  const abs = path.join(ROOT, rel);
  if (!existsSync(abs)) return;
  if (statSync(abs).isDirectory()) for (const n of readdirSync(abs).sort()) walk(`${rel.replace(/\/$/, '')}/${n}`, out);
  else out.push(rel);
};

export function buildFileList({ dev = !!process.env.SW_DEV_PAGES, root = ROOT } = {}) {
  const text = readFileSync(path.join(root, 'precache-manifest.js'), 'utf8');
  const m = JSON.parse(text.slice(text.indexOf('= ') + 2).replace(/;\s*$/, ''));
  const list = Object.keys(m.files).filter((p) => dev ? !p.startsWith('proposals/') : !DEV_PREFIXES.some((d) => p.startsWith(d)));
  for (const a of LAZY_ASSETS) walk(a, list);
  return [...new Set(list)].sort();
}

export function stage(dest = path.join(path.dirname(fileURLToPath(import.meta.url)), 'stage', 'game')) {
  rmSync(dest, { recursive: true, force: true });
  const files = buildFileList();
  for (const f of files) { const to = path.join(dest, f); mkdirSync(path.dirname(to), { recursive: true }); copyFileSync(path.join(ROOT, f), to); }
  return { dest, files };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--stage')) {
    const { dest, files } = stage();
    console.log(`staged ${files.length} files into ${dest}`);
  } else {
    const files = buildFileList();
    const bytes = files.reduce((n, f) => n + statSync(path.join(ROOT, f)).size, 0);
    console.log(files.join('\n'));
    console.error(`${files.length} files, ${(bytes / 1048576).toFixed(1)} MB`);
  }
}
