// The commodity market: prices by economy, stock that runs down, buying and selling a tonne at a time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { COMMODITIES, marketAt, tradeSummary, buyOne, sellOne, isCommodity, economiesOf } from '../src/flight/market.js';
import { ORES } from '../src/flight/mining.js';
import { newProfile } from '../src/flight/career.js';

const row = (M, name) => M.find((c) => c.name === name);

test('what an economy makes is cheap there, and dear where it is wanted', () => {
  const farm = marketAt('p1', ['Agriculture'], 1e6), works = marketAt('p2', ['Industrial'], 1e6);
  const grainFarm = row(farm, 'Grain'), grainWorks = row(works, 'Grain');
  assert.ok(grainFarm.made && grainFarm.buy != null && grainFarm.stock > 50);
  assert.ok(grainWorks.wanted && grainWorks.buy == null && grainWorks.demand === 'high');
  assert.ok(grainWorks.sell > grainFarm.buy, 'a profit hauling grain from the farm to the works');
  const mach = row(works, 'Agricultural Machinery');
  assert.ok(row(farm, 'Agricultural Machinery').sell > mach.buy, 'and machinery back');
  for (const c of farm) assert.ok(c.sell > 0 && (c.buy == null || c.buy > c.sell), `${c.name}: the port takes its spread`);
  assert.deepEqual(marketAt('p0', [], 1e6), [], 'nobody there, no market');
});

test('prices drift from day to day but are the same all day; buying runs the stock down', () => {
  const a = marketAt('p1', ['Agriculture'], 1e6), b = marketAt('p1', ['Agriculture'], 1e6 + 3600), c = marketAt('p1', ['Agriculture'], 1e6 + 86400 * 3);
  assert.deepEqual(a, b);
  assert.ok(COMMODITIES.some((_, i) => a[i].sell !== c[i].sell));
  const less = marketAt('p1', ['Agriculture'], 1e6, { Grain: 10 });
  assert.equal(row(less, 'Grain').stock, row(a, 'Grain').stock - 10);
});

test('a tonne at a time, into the hold and out, the hold and the purse permitting', () => {
  const p = newProfile(); p.credits = 1000; p.cargo = [];
  const M = marketAt('p1', ['Agriculture'], 1e6), g = row(M, 'Grain');
  assert.match(buyOne(p, g, 2), /Bought/);
  assert.match(buyOne(p, g, 2), /Bought/);
  assert.match(buyOne(p, g, 2), /hold is full/);
  assert.equal(p.cargo.length, 2);
  assert.equal(p.credits, 1000 - 2 * g.buy);
  const wanted = row(marketAt('p2', ['Industrial'], 1e6), 'Grain');
  const r = sellOne(p, wanted);
  assert.equal(r.profit, wanted.sell - g.buy);
  assert.equal(p.cargo.length, 1);
  assert.match(sellOne(p, row(M, 'Robotics')).msg, /No Robotics/);
  assert.match(buyOne({ credits: 1, cargo: [] }, g, 8), /Not enough credits/);
});

test('the ores from the rings are commodities, wanted by the makers; a system sums up what it trades', () => {
  for (const o of ORES) assert.ok(isCommodity(o.name), o.name);
  const gold = row(marketAt('p3', ['High Tech'], 1e6), 'Gold');
  assert.ok(gold.wanted && gold.sell > 4400);
  assert.ok(!isCommodity('Salvaged alloys'), 'salvage is not traded: it sells itself on docking');
  const t = tradeSummary(['Agriculture']);
  assert.ok(t.exports.includes('Liquor') && t.imports.length > 0);
  assert.deepEqual(economiesOf({ economy: 'Extraction / Industrial' }), ['Extraction', 'Industrial']);
  assert.deepEqual(economiesOf({ economy: 'None' }), []);
});
