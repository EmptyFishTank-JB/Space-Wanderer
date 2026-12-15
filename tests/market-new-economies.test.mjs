// Markets for the Military, Terraforming and Colony economies: each makes and wants goods of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { COMMODITIES, marketAt, tradeSummary, isCommodity } from '../src/flight/market.js';
import { ECONOMY_LIST } from '../src/space/atlas.js';

const row = (M, name) => M.find((c) => c.name === name);

test('each new economy makes something cheap and wants something dear', () => {
  for (const e of ['Military', 'Terraforming', 'Colony']) { // (Service and Tourism only consume, by design)
    assert.ok(ECONOMY_LIST.includes(e));
    const M = marketAt('p1', [e], 1e6);
    assert.ok(M.some((c) => c.made && !c.wanted && c.buy != null && c.stock > 50), `${e} makes something`);
    assert.ok(M.some((c) => c.wanted && !c.made && c.buy == null && c.demand === 'high'), `${e} wants something`);
    const t = tradeSummary([e]);
    assert.ok(t.exports.length > 0 && t.imports.length > 0, `${e} shows trade on the galaxy map`);
  }
});

test('the new goods are traded, made by the economies named', () => {
  for (const n of ['Munitions', 'Armor Plating', 'Atmospheric Processors', 'Soil Cultures', 'Prefab Habitats']) assert.ok(isCommodity(n), n);
  assert.ok(row(marketAt('m', ['Military'], 1e6), 'Munitions').made);
  assert.ok(row(marketAt('m', ['Military'], 1e6), 'Armor Plating').made);
  assert.ok(row(marketAt('t', ['Terraforming'], 1e6), 'Atmospheric Processors').made);
  assert.ok(row(marketAt('t', ['Terraforming'], 1e6), 'Soil Cultures').made);
  assert.ok(row(marketAt('c', ['Colony'], 1e6), 'Prefab Habitats').wanted);
  assert.ok(row(marketAt('i', ['Industrial'], 1e6), 'Prefab Habitats').made, 'the works make the habitats the colonies want');
  for (const c of COMMODITIES) assert.ok(c.makes.length && c.base > 0, c.name);
});

test('a profit hauling between the economies', () => {
  const profit = (name, from, to) => row(marketAt('b', [to], 1e6), name).sell - row(marketAt('a', [from], 1e6), name).buy;
  assert.ok(profit('Prefab Habitats', 'Industrial', 'Colony') > 0);
  assert.ok(profit('Atmospheric Processors', 'Terraforming', 'Colony') > 0);
  assert.ok(profit('Soil Cultures', 'Terraforming', 'Agriculture') > 0);
  assert.ok(profit('Munitions', 'Military', 'Extraction') > 0);
  assert.ok(profit('Grain', 'Agriculture', 'Military') > 0);
  assert.ok(profit('Handicrafts', 'Colony', 'Tourism') > 0);
});

test('a mixed economy blends: it makes what either makes, and wants what either wants', () => {
  const M = marketAt('x', ['Military', 'Terraforming'], 1e6);
  assert.ok(row(M, 'Munitions').made && row(M, 'Soil Cultures').made);
  assert.ok(row(M, 'Hydrogen Fuel').wanted);
  const solo = marketAt('x', ['Military'], 1e6);
  assert.ok(!row(solo, 'Soil Cultures').made);
  // made by one and wanted by the other: sold at the in-between price, wanted and made both
  const both = marketAt('x', ['Colony', 'Terraforming'], 1e6);
  assert.ok(row(both, 'Soil Cultures').made && row(both, 'Soil Cultures').wanted);
  assert.ok(row(both, 'Soil Cultures').buy > row(marketAt('x', ['Terraforming'], 1e6), 'Soil Cultures').buy * 0.99);
});
