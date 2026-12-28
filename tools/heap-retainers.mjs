// What keeps an object alive in a heap snapshot (tools/world-soak.mjs --snap): the objects that have all the properties named, and for each the
// shortest chains of retainers back to the page's roots (breadth first from the roots, weak edges left out). docs/crash-memory/README.md.
//   node tools/heap-retainers.mjs FILE.heapsnapshot --props sys,bodies,byId [--where sys.id=mw1:0.-6.-2.3] [--max 4] [--depth 30]
// (--where follows one property to a string: an object whose sys has id "mw1:0.-6.-2.3"; ^= for a prefix.)
import fs from 'node:fs';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const file = args.find((a) => a.endsWith('.heapsnapshot')), PROPS = opt('--props', 'sys,bodies,byId').split(','), WHERE = opt('--where', ''), MAX = Number(opt('--max', 4));
const j = JSON.parse(fs.readFileSync(file, 'utf8')), m = j.snapshot.meta, NF = m.node_fields.length, EF = m.edge_fields.length;
const nT = m.node_fields.indexOf('type'), nN = m.node_fields.indexOf('name'), nE = m.node_fields.indexOf('edge_count'), nS = m.node_fields.indexOf('self_size');
const eT = m.edge_fields.indexOf('type'), eN = m.edge_fields.indexOf('name_or_index'), eTo = m.edge_fields.indexOf('to_node');
const types = m.node_types[0], etypes = m.edge_types[0], S = j.strings, N = j.nodes, E = j.edges, n = N.length / NF;
const first = new Uint32Array(n + 1);
for (let i = 0, e = 0; i < n; i++) { first[i] = e; e += N[i * NF + nE] * EF; }
first[n] = E.length;
const type = (i) => types[N[i * NF + nT]], name = (i) => S[N[i * NF + nN]];
const ename = (e) => { const t = etypes[E[e + eT]]; return t === 'element' || t === 'hidden' ? `[${E[e + eN]}]` : String(S[E[e + eN]]); };
const prop = (i, p) => { for (let e = first[i]; e < first[i + 1]; e += EF) if (etypes[E[e + eT]] === 'property' && S[E[e + eN]] === p) return E[e + eTo] / NF; return -1; };
// the objects asked for
const wanted = [];
for (let i = 0; i < n; i++) {
  if (type(i) !== 'object') continue;
  if (!PROPS.every((p) => prop(i, p) >= 0)) continue;
  if (WHERE) { const pre = WHERE.includes('^='), [path, val] = WHERE.split(pre ? '^=' : '='); let at = i; for (const p of path.split('.')) { at = at >= 0 ? prop(at, p) : -1; } if (at < 0 || (pre ? !String(name(at)).startsWith(val) : name(at) !== val)) continue; }
  wanted.push(i);
}
console.log(`${wanted.length} objects with ${PROPS.join(', ')}${WHERE ? ` and ${WHERE}` : ''}`);
// breadth first from the root (node 0), strong edges only: each node's parent edge
const parent = new Int32Array(n).fill(-2), pedge = new Int32Array(n).fill(-1);
parent[0] = -1;
let q = [0];
while (q.length) {
  const nq = [];
  for (const i of q) for (let e = first[i]; e < first[i + 1]; e += EF) {
    const t = etypes[E[e + eT]]; if (t === 'weak' || t === 'shortcut') continue;
    const to = E[e + eTo] / NF; if (parent[to] !== -2) continue;
    parent[to] = i; pedge[to] = e; nq.push(to);
  }
  q = nq;
}
for (const w of wanted.slice(0, MAX)) {
  if (parent[w] === -2) { console.log('  not reachable from the roots (garbage: would be collected)'); continue; }
  const chain = [];
  for (let at = w; at > 0 && chain.length < Number(opt('--depth', 30)); at = parent[at]) chain.push(`${type(parent[at])}:${name(parent[at]).slice(0, 50)} .${ename(pedge[at])}`);
  console.log(`\n  object ${w} (${name(w)}), held by:\n    ${chain.join('\n    ')}`);
}
