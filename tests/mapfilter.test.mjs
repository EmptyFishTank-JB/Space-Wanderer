// The galaxy map's filters: which kinds of star, which systems, and a population range on sliders.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { defaultFilter, cleanFilter, passes, filterRows, rowState, toggleRow, stepRow, filterSummary, isFiltering, popLabel, POP_STEPS, STAR_CLASSES } from '../src/space/mapfilter.js';
import { neighbors } from '../src/space/galaxy.js';
import { inhabited, stationIn } from '../src/space/ports.js';
import { systemProfile } from '../src/space/atlas.js';

const star = (o) => ({ cls: 'G', inhabited: false, faction: null, station: false, scoop: true, reach: true, ...o });

test('everything shows until something is switched off', () => {
  const f = defaultFilter();
  assert.ok(!isFiltering(f));
  assert.equal(filterSummary(f), '');
  for (const c of STAR_CLASSES) assert.ok(passes(f, star({ cls: c }), () => 0));
  assert.ok(passes(f, star({ inhabited: true, faction: 'hale' }), () => 5e6));
});

test('the star kinds, the systems and the allegiances each switch on and off', () => {
  const f = defaultFilter(), rows = filterRows();
  const row = (id) => rows.find((r) => r.id === id);
  toggleRow(f, row('cls:M'));
  assert.ok(!passes(f, star({ cls: 'M' }), () => 0) && passes(f, star({ cls: 'K' }), () => 0));
  assert.equal(rowState(f, row('cls:M')).on, false);
  toggleRow(f, row('uninhabited'));
  assert.ok(!passes(f, star(), () => 0), 'uninhabited off');
  assert.ok(passes(f, star({ inhabited: true, faction: 'lantern' }), () => 1e4));
  toggleRow(f, row('fac:lantern'));
  assert.ok(!passes(f, star({ inhabited: true, faction: 'lantern' }), () => 1e4) && passes(f, star({ inhabited: true, faction: 'cobalt' }), () => 1e4));
  toggleRow(f, row('station'));
  assert.ok(!passes(f, star({ inhabited: true, faction: 'cobalt' }), () => 1e4) && passes(f, star({ inhabited: true, faction: 'cobalt', station: true }), () => 1e4));
  assert.match(filterSummary(f), /no M/);
  stepRow(f, row('cls:M'), 1); // right turns a check on
  assert.ok(f.cls.M);
  toggleRow(f, row('reset'));
  assert.ok(!isFiltering(f));
});

test('the population sliders step by powers of ten and never cross', () => {
  const f = defaultFilter(), rows = filterRows(), lo = rows.find((r) => r.id === 'popMin'), hi = rows.find((r) => r.id === 'popMax');
  assert.equal(popLabel(f.popMin), 'any');
  assert.equal(popLabel(f.popMax, true), 'no limit');
  for (let i = 0; i < 4; i++) stepRow(f, lo, 1);
  assert.equal(POP_STEPS[f.popMin], 1e6);
  assert.equal(rowState(f, lo).text, '1 million');
  assert.ok(!passes(f, star({ inhabited: true }), () => 5e5));
  assert.ok(passes(f, star({ inhabited: true }), () => 2e6));
  assert.ok(!passes(f, star(), () => 0), 'nobody lives there: not at least a million');
  for (let i = 0; i < 20; i++) stepRow(f, hi, -1);
  assert.equal(f.popMax, 0);
  assert.equal(f.popMin, 0, 'the lower one pushed down with it');
  assert.ok(passes(f, star(), () => 0) && !passes(f, star({ inhabited: true }), () => 10), 'at most none: only the empty systems');
  assert.deepEqual(cleanFilter({ popMin: 9, popMax: 3, cls: { O: false } }).popMin, 3);
  assert.equal(cleanFilter({ cls: { O: false } }).cls.G, true, 'an old saved filter filled in');
  assert.deepEqual(cleanFilter('junk'), defaultFilter());
});

test('on real stars: a minimum population leaves only systems with that many people', () => {
  const s = fresh('mapfilter-tests'), seed = s.space.galaxySeed;
  const recs = neighbors(seed, s.space.pos, 30, data.space).map((x) => {
    const who = inhabited(seed, x), cls = data.space.starClasses[x.cls] || {};
    return { id: x.id, cls: x.cls, inhabited: !!who, faction: who && who.faction, station: who ? !!stationIn(seed, x.id, data.space) : false, scoop: !!cls.scoopable, reach: true };
  });
  const pop = (x) => systemProfile(seed, x.id, data.space).population;
  const f = defaultFilter();
  f.popMin = POP_STEPS.indexOf(1e7);
  const kept = recs.filter((x) => passes(f, x, pop));
  assert.ok(kept.length > 0 && kept.length < recs.length, `${kept.length} of ${recs.length}`);
  assert.ok(kept.every((x) => pop(x) >= 1e7));
});
