// Writes docs/golden/README.md's numbers section and docs/golden/numbers.json from the runs' numbers-<renderer>.json (tools/golden-run.mjs --shots).
//   node tools/golden-report.mjs [--dir docs/golden]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { reportMarkdown } from './golden-steps.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), i = args.indexOf('--dir'), DIR = path.resolve(i >= 0 ? args[i + 1] : path.join(ROOT, 'docs', 'golden'));
const docs = ['gpu', 'software'].map((r) => path.join(DIR, `numbers-${r}.json`)).filter((f) => fs.existsSync(f)).map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
if (!docs.length) { console.log('no numbers-<renderer>.json in', DIR); process.exit(1); }
fs.writeFileSync(path.join(DIR, 'numbers.json'), JSON.stringify({ runs: docs }, null, 1));
const readme = path.join(DIR, 'README.md'), A = '<!-- numbers:start -->', B = '<!-- numbers:end -->';
let text = fs.existsSync(readme) ? fs.readFileSync(readme, 'utf8') : `${A}\n${B}\n`;
const a = text.indexOf(A), b = text.indexOf(B);
if (a < 0 || b < a) { console.log('README.md has no numbers markers'); process.exit(1); }
fs.writeFileSync(readme, text.slice(0, a + A.length) + '\n' + reportMarkdown(docs) + '\n' + text.slice(b));
console.log('wrote', path.relative(ROOT, readme), 'and numbers.json from', docs.map((d) => d.renderer).join(', '));
