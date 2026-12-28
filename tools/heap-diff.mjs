// Two heap snapshots of the same page (tools/world-soak.mjs --snap), compared: what grew between them, by constructor (count and self bytes), and for the
// biggest new typed arrays and ArrayBuffers the chain of what holds them (the first retainer path back to a named owner). docs/crash-memory/README.md.
//   node tools/heap-diff.mjs A.heapsnapshot B.heapsnapshot [--top 30] [--paths 12]
import fs from 'node:fs';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const [fa, fb] = args.filter((a) => !a.startsWith('--') && !/^\d+$/.test(a));
const TOP = Number(opt('--top', 30)), PATHS = Number(opt('--paths', 12));

function load(file) {
  const j = JSON.parse(fs.readFileSync(file, 'utf8')), m = j.snapshot.meta, NF = m.node_fields.length, EF = m.edge_fields.length;
  const nT = m.node_fields.indexOf('type'), nN = m.node_fields.indexOf('name'), nId = m.node_fields.indexOf('id'), nS = m.node_fields.indexOf('self_size'), nE = m.node_fields.indexOf('edge_count');
  const eT = m.edge_fields.indexOf('type'), eN = m.edge_fields.indexOf('name_or_index'), eTo = m.edge_fields.indexOf('to_node');
  const types = m.node_types[0], etypes = m.edge_types[0], S = j.strings, N = j.nodes, E = j.edges, n = N.length / NF;
  const first = new Uint32Array(n + 1);
  for (let i = 0, e = 0; i < n; i++) { first[i] = e; e += N[i * NF + nE] * EF; }
  first[n] = E.length;
  return { n, NF, EF, N, E, S, types, etypes, first, nT, nN, nId, nS, eT, eN, eTo,
    type: (i) => types[N[i * NF + nT]], name: (i) => S[N[i * NF + nN]], id: (i) => N[i * NF + nId], self: (i) => N[i * NF + nS] };
}
const A = load(fa), B = load(fb);
const keyOf = (H, i) => { const t = H.type(i); return t === 'object' || t === 'native' ? `${t}:${H.name(i)}` : t === 'closure' ? 'closure' : t === 'array' ? `array:${H.name(i)}` : t; };
const agg = (H) => { const m = new Map(); for (let i = 0; i < H.n; i++) { const k = keyOf(H, i); let r = m.get(k); if (!r) m.set(k, (r = { n: 0, b: 0 })); r.n++; r.b += H.self(i); } return m; };
const ma = agg(A), mb = agg(B);
const rows = [...mb].map(([k, r]) => { const a = ma.get(k) || { n: 0, b: 0 }; return { k, dn: r.n - a.n, db: r.b - a.b, n: r.n, b: r.b }; }).sort((x, y) => y.db - x.db);
const MB = (b) => (b / 1048576).toFixed(2);
let tot = 0; for (let i = 0; i < A.n; i++) tot -= A.self(i); for (let i = 0; i < B.n; i++) tot += B.self(i);
console.log(`self bytes: ${MB(tot)} MB more in B (${A.n} -> ${B.n} nodes)`);
console.log('grew most (B - A):'); for (const r of rows.slice(0, TOP)) console.log(`  ${MB(r.db).padStart(9)} MB ${String(r.dn).padStart(8)} x  ${r.k.slice(0, 90)}  (now ${MB(r.b)} MB, ${r.n})`);
// the retainers in B: a reverse edge list
const ret = new Map(); // to -> [from, edgeIndex]
for (let i = 0; i < B.n; i++) for (let e = B.first[i]; e < B.first[i + 1]; e += B.EF) {
  const t = B.etypes[B.E[e + B.eT]]; if (t === 'weak' || t === 'shortcut') continue;
  const to = B.E[e + B.eTo] / B.NF; let l = ret.get(to); if (!l) ret.set(to, (l = [])); l.push([i, e]);
}
const idsA = new Set(); for (let i = 0; i < A.n; i++) idsA.add(A.id(i));
const big = []; for (let i = 0; i < B.n; i++) if (!idsA.has(B.id(i)) && /ArrayBuffer|Array$|system \/ JSArrayBufferData/.test(B.name(i)) && B.self(i) > 65536) big.push(i);
big.sort((x, y) => B.self(y) - B.self(x));
const edgeName = (e) => { const t = B.etypes[B.E[e + B.eT]], v = B.E[e + B.eN]; return t === 'element' || t === 'hidden' ? `[${v}]` : String(B.S[v]); };
console.log(`\nnew big buffers in B (${big.length}), and what holds them:`);
for (const i of big.slice(0, PATHS)) {
  const path = []; let at = i; const seen = new Set();
  for (let d = 0; d < 14; d++) {
    const l = (ret.get(at) || []).filter(([f]) => !seen.has(f) && B.type(f) !== 'hidden' || true);
    const pick = l.find(([f]) => !seen.has(f) && /object|closure|array/.test(B.type(f)) && !/^system/.test(B.name(f))) || l.find(([f]) => !seen.has(f));
    if (!pick) break;
    seen.add(pick[0]); path.push(`${edgeName(pick[1])} <- ${B.type(pick[0])}:${B.name(pick[0]).slice(0, 40)}`); at = pick[0];
    if (B.type(at) === 'synthetic') break;
  }
  console.log(`  ${MB(B.self(i))} MB ${B.name(i)}: ${path.join('  ')}`);
}
