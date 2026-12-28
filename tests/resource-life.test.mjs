// What the page holds and letting go of a system's things (src/render/resource-life.js, docs/crash-memory/README.md): the caches' size reports, the
// holders told when the ship leaves a system, and that one holder's throw does not stop the others.
import test from 'node:test';
import assert from 'node:assert/strict';
import { trackCache, memoryReport, onSystemLeft, systemLeft, bytesOf, resetResourceLifeForTest } from '../src/render/resource-life.js';

test('memoryReport sums the registered caches and survives a report that throws', () => {
  resetResourceLifeForTest();
  trackCache('a', () => ({ n: 2, bytes: 1048576 }));
  trackCache('b', () => ({ n: 1, bytes: 1048576, cap: 4 }));
  trackCache('bad', () => { throw new Error('no'); });
  const r = memoryReport();
  assert.equal(r.bytes, 2097152); assert.equal(r.mb, 2);
  assert.deepEqual(r.caches.b, { n: 1, bytes: 1048576, cap: 4 });
  assert.match(r.caches.bad.error, /no/);
  trackCache('a', () => ({ n: 0, bytes: 0 })); // (registered again: replaced, not added)
  assert.equal(memoryReport().bytes, 1048576);
});

test('systemLeft tells every holder once per switch, not for the same system, and goes on past a throw', () => {
  resetResourceLifeForTest();
  const told = [];
  const off = onSystemLeft((from, to) => told.push(`${from}>${to}`));
  onSystemLeft(() => { throw new Error('holder broke'); });
  const warn = console.warn; console.warn = () => {};
  try {
    assert.equal(systemLeft('sol', 'mavis'), 1);
    assert.equal(systemLeft('mavis', 'mavis'), 0); // (no switch)
    assert.equal(systemLeft(null, 'sol'), 0); // (the first system of a flight: nothing left)
    off();
    systemLeft('mavis', 'sol');
  } finally { console.warn = warn; }
  assert.deepEqual(told, ['sol>mavis']);
});

test('bytesOf counts typed arrays and buffers only', () => {
  assert.equal(bytesOf(new Float32Array(4), new ArrayBuffer(10), null, 5, 'x'), 26);
});
