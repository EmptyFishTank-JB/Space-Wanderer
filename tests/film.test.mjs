// The film look's setting: off, subtle, strong, each stronger than the last; anything else refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FILM_LOOKS, FILM_NAMES, filmParams, filmLook, setFilmLook } from '../src/render/film.js';

test('the film look: off draws nothing extra, and each level is stronger than the last', () => {
  assert.deepEqual(FILM_LOOKS, [0, 1, 2]);
  assert.equal(FILM_NAMES.length, FILM_LOOKS.length);
  assert.equal(filmParams(0), null);
  const a = filmParams(1), b = filmParams(2);
  for (const k of ['ca', 'grain', 'vignette']) assert.ok(b[k] > a[k] && a[k] > 0, k);
  assert.ok(b.ca < 0.02, 'the fringes stay a hair wide');
});

test('the setting takes only the levels there are', () => {
  const was = filmLook();
  assert.equal(setFilmLook(2), 2);
  assert.equal(setFilmLook(7), 2);
  assert.equal(setFilmLook(0), 0);
  setFilmLook(was);
});
