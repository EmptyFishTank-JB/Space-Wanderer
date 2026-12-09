const symbols = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!$%&()*+,-./:;<=>?@[]^_{}|~';
const hexColor = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i;
const forbidden = new Set(['__proto__', 'prototype', 'constructor']);
const keys = ['material', 'rotation', 'scale', 'offset'];

function authoredTile(label, palette, rows, options = {}) {
  return { label, palette, tile: rows, tileMeters: 0.8, ...options };
}

function panel(label, tones, period) {
  const [base, seams, lip, fastener] = tones;
  return authoredTile(label, { '.': base, '-': seams, '+': lip, 'x': fastener }, [
    '--------', '+......+', '+.x..x.+', '+......+', '+......+', '+.x..x.+', '+......+', '++++++++',
  ], { tileMeters: period });
}

export const starterMaterials = {
  graphite: panel('Graphite pressure plate', ['#364049', '#222a32', '#485763', '#859298'], 1.4),
  enamel: panel('Cream hull enamel', ['#bcb5a0', '#777260', '#d8d0b5', '#595f61'], 1.5),
  teal: panel('Petrol-blue service cladding', ['#346068', '#253940', '#538286', '#83aaa4'], 1.2),
  bulkhead: panel('Pressure cabin cassette', ['#93968d', '#5e6868', '#bec2b1', '#4a5d61'], 1.2),
  steel: panel('Brushed steel fittings', ['#747f83', '#3f4d57', '#9eacac', '#53616a'], 1.0),
  orange: panel('Amber latch enamel', ['#b77342', '#6d4935', '#dc9e67', '#674336'], 0.65),
  deck: authoredTile('Pressed deck tread', { '.': '#424f50', 'x': '#586763', '-': '#2f3c3d' }, [
    '........', '.xx..x..', '.--..x..', '.....-..', '........', '.x..xx..', '.x..--..', '.-......',
  ], { tileMeters: 0.65 }),
  rubber: authoredTile('Fluted pressure seal', { '.': '#2e383d', '+': '#485354', '-': '#192429' }, [
    '.+-.+-.+', '.+-.+-.+', '.+-.+-.+', '.+-.+-.+', '.+-.+-.+', '.+-.+-.+', '.+-.+-.+', '.+-.+-.+',
  ], { tileMeters: 0.36 }),
  stencil: authoredTile('Angled hazard marking', { '.': '#334046', 'x': '#c68952' }, [
    'xxxx....', '.xxxx...', '..xxxx..', '...xxxx.', '....xxxx', 'x....xxx', 'xx....xx', 'xxx....x',
  ], { tileMeters: 0.6 }),
  cable: authoredTile('Shielded signal and power loom', { '.': '#243038', '+': '#57928b', 'x': '#bf8758', '-': '#485c61' }, [
    '........', '++++-+++', '....-...', 'xxxx-xxx', '....-...', '++++-+++', '....-...', '........',
  ], { tileMeters: 0.42 }),
  copper: authoredTile('Copper coolant line', { '.': '#986846', '-': '#5a3b2d', '+': '#c89962', 'x': '#7a8175' }, [
    '---xx---', '+++xx+++', '...xx...', '...xx...', '...xx...', '...xx...', '---xx---', '---xx---',
  ], { tileMeters: 0.56 }),
  vent: authoredTile('Dark return grille', { '.': '#435153', '-': '#212f33', '+': '#6b7671' }, [
    '........', '.++++++.', '.------.', '........', '.++++++.', '.------.', '........', '........',
  ]),
  cyan: authoredTile('Cyan status display', { '.': '#142830', '+': '#72c6c3', '-': '#305866' }, [
    '........', '.+...+..', '.--..+..', '.-...+..', '.-+..+..', '.-..++..', '.-----..', '........',
  ], { projection: 'fit', emissive: 0.78 }),
  amber: authoredTile('Amber status display', { '.': '#2b2720', '+': '#ebbc7b', '-': '#6e553c' }, [
    '........', '.+...+..', '.--..+..', '.-...+..', '.-+..+..', '.-..++..', '.-----..', '........',
  ], { projection: 'fit', emissive: 0.82 }),
  light: authoredTile('Warm utility diffuser', { '.': '#5d5a4f', '+': '#f1e5bc', '-': '#bcb596' }, [
    '........', '.------+', '.+++++++', '.+++++++', '.+++++++', '.+++++++', '.------+', '........',
  ], { projection: 'fit', emissive: 0.94 }),
  glass: authoredTile('Smoked canopy laminate', { '.': '#325669', '+': '#648690', '-': '#496b79' }, [
    '--------', '........', '.....+..', '....+...', '...+....', '..+.....', '........', '--------',
  ], { projection: 'fit', alpha: 0.22 }),
  exit_marker: authoredTile('Illuminated exit direction sign', { '.': '#192c29', '+': '#b7d5aa', '-': '#3e6351' }, [
    '--------------------------------',
    '....+++.+.+.+++.+++......+......',
    '....+...+.+..+...+........+.....',
    '....++...+...+...+....++++++....',
    '....+...+.+..+...+........+.....',
    '....+++.+.+.+++..+.......+......',
    '................................',
    '--------------------------------',
  ], { projection: 'fit', emissive: 0.85 }),
  shutter_rib: authoredTile('Petrol pressure shutter slats', { '.': '#3c5257', '-': '#203238', '+': '#587173' }, [
    '--------', '++++++++', '........', '........', '--------', '++++++++', '........', '........',
  ], { tileMeters: 0.5 }),
};

function validId(id) {
  return typeof id === 'string' && id.length > 0 && !forbidden.has(id);
}

function dimension(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 128 || (n & (n - 1)) !== 0) {
    throw new RangeError('Texture dimensions must be powers of two from 1 to 128.');
  }
  return n;
}

function validColor(color) {
  if (typeof color !== 'string' || !hexColor.test(color)) {
    throw new TypeError('Use a six-digit RGB or eight-digit RGBA hex color.');
  }
  return color.toLowerCase();
}

function colorBytes(color) {
  const hex = validColor(color).slice(1);
  return [0, 2, 4, 6].map((i) => i < hex.length ? parseInt(hex.slice(i, i + 2), 16) : 255);
}

function checkedTile(material) {
  const { tile, palette } = material || {};
  if (!Array.isArray(tile) || typeof tile[0] !== 'string' || !palette || typeof palette !== 'object') {
    throw new TypeError('A texture needs a tile and palette.');
  }
  const width = dimension(tile[0].length);
  const height = dimension(tile.length);
  const colors = new Map();
  for (const [symbol, color] of Object.entries(palette)) {
    if (symbol.length !== 1) throw new TypeError('Each palette key must be a single character.');
    colors.set(symbol, colorBytes(color));
  }
  if (!tile.every((row) => typeof row === 'string' && row.length === width && [...row].every((c) => colors.has(c)))) {
    throw new TypeError('Each texture row must match the tile width and use only palette characters.');
  }
  return { width, height, colors };
}

export function materialTile(material) {
  const { width, height, colors } = checkedTile(material);
  const rgba = new Uint8ClampedArray(width * height * 4);
  let at = 0;
  for (const row of material.tile) {
    for (const c of row) {
      rgba.set(colors.get(c), at);
      at += 4;
    }
  }
  return { width, height, rgba };
}

function finite(value, name) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new TypeError(`${name} must be a finite number.`);
  return n;
}

function amount(value, name, min, max) {
  const n = finite(value, name);
  if (n < min || n > max) throw new RangeError(`${name} must be between ${min} and ${max}.`);
  return n;
}

function vector(value, name, min, max) {
  if (!Array.isArray(value) || value.length !== 2) throw new TypeError(`${name} needs two numbers.`);
  return value.map((v) => amount(v, name, min, max));
}

function refId(ref) {
  if (typeof ref === 'string' && validId(ref)) return ref;
  if (ref && validId(ref.id)) {
    if (['room', 'rooms'].includes(ref.kind) && ['floor', 'wall', 'ceiling'].includes(ref.surface)) {
      return `room:${ref.id}:${ref.surface}`;
    }
    return ref.id;
  }
  throw new TypeError('Select a room surface or ship part.');
}

function authoredSurface(project, ref) {
  const geometry = project.geometry || {};
  const roomRef = /^rooms?:(.+):(floor|wall|ceiling)$/.exec(ref);
  if (roomRef) {
    const [, id, channel] = roomRef;
    const room = (geometry.rooms || []).find((r) => r.id === id);
    return {
      material: room?.[`${channel}Material`] || ({ floor: 'deck', wall: 'bulkhead', ceiling: 'graphite' })[channel],
      ...room?.[`${channel}Surface`],
    };
  }
  const scope = /^(interior|exterior|windows|portals):(.+)$/.exec(ref);
  for (const group of scope ? [scope[1]] : ['interior', 'exterior', 'windows', 'portals']) {
    const part = (geometry[group] || []).find((p) => p.id === (scope?.[2] || ref));
    if (part) return { material: part.material || ({ windows: 'glass', portals: 'steel' })[group], ...part.surface };
  }
  return {};
}

function savedSurface(project, ref, key) {
  if (project.surfaces?.[key]) return project.surfaces[key];
  return typeof ref === 'object' ? project.surfaces?.[`${ref.kind}:${ref.id}`] : undefined;
}

export function getSurface(project, ref, fallback = 'graphite') {
  const key = refId(ref);
  const surface = { ...authoredSurface(project, key), ...savedSurface(project, ref, key) };
  return {
    material: surface.material || fallback,
    rotation: surface.rotation ?? 0,
    scale: [...(surface.scale ?? [1, 1])],
    offset: [...(surface.offset ?? [0, 0])],
  };
}

export function setSurface(project, ref, patch) {
  const key = refId(ref);
  const edited = { ...savedSurface(project, ref, key) };
  if ('material' in patch) {
    if (!validId(patch.material) || !Object.hasOwn(project.materials || {}, patch.material)) {
      throw new Error(`Unknown material ${patch.material}`);
    }
    edited.material = patch.material;
  }
  if ('rotation' in patch) edited.rotation = ((finite(patch.rotation, 'Rotation') % 360) + 360) % 360;
  if ('scale' in patch) edited.scale = vector(patch.scale, 'UV scale', 0.01, 100);
  if ('offset' in patch) edited.offset = vector(patch.offset, 'UV offset', -100, 100);
  project.surfaces ??= {};
  project.surfaces[key] = Object.fromEntries(keys.filter((id) => id in edited).map((id) => [id, edited[id]]));
  return getSurface(project, key);
}

export function resetSurface(project, ref) {
  const key = refId(ref);
  if (project.surfaces) {
    delete project.surfaces[key];
    if (typeof ref === 'object') delete project.surfaces[`${ref.kind}:${ref.id}`];
  }
  return getSurface(project, key);
}

export function surfaceUV(u, v, surface) {
  const [su, sv] = surface?.scale ?? [1, 1];
  const [ou, ov] = surface?.offset ?? [0, 0];
  const angle = (surface?.rotation ?? 0) * Math.PI / 180;
  const x = (u - 0.5) * su;
  const y = (v - 0.5) * sv;
  const s = Math.sin(angle);
  const c = Math.cos(angle);
  return [0.5 + x * c - y * s + ou, 0.5 + x * s + y * c + ov];
}

function chooseSpec(spec, old = {}) {
  const tile = spec.tile ?? old.tile;
  const palette = spec.palette ?? old.palette;
  const { width = 8, height = width, color = '#53636a' } = spec;
  const chosen = {
    label: String(spec.label ?? old.label ?? 'Paint').trim() || 'Paint',
    tileMeters: amount(spec.tileMeters ?? old.tileMeters ?? 0.8, 'Texture repeat size', 0.01, 100),
    tile: tile ? [...tile] : Array(dimension(height)).fill('.'.repeat(dimension(width))),
    palette: palette ? { ...palette } : { '.': validColor(color) },
  };
  const projection = spec.projection ?? old.projection;
  if (projection === 'fit') chosen.projection = 'fit';
  else if (projection !== 'repeat' && projection !== undefined) throw new Error('Use fit or repeat projection.');
  for (const key of ['alpha', 'emissive']) {
    const value = spec[key] ?? old[key];
    if (value !== undefined) chosen[key] = amount(value, key, 0, 1);
  }
  checkedTile(chosen);
  return chosen;
}

export function addMaterial(project, spec) {
  if (!validId(spec.id)) throw new Error('Choose a nonempty material ID.');
  if (Object.hasOwn(project.materials || {}, spec.id)) throw new Error(`Material ${spec.id} already exists.`);
  const added = chooseSpec(spec);
  project.materials ??= {};
  project.materials[spec.id] = added;
  return added;
}

export function updateMaterial(project, id, patch) {
  if (!validId(id) || !Object.hasOwn(project.materials || {}, id)) throw new Error(`Unknown material ${id}`);
  const updated = chooseSpec(patch, project.materials[id]);
  project.materials[id] = updated;
  return updated;
}

export function resizeMaterial(project, id, width, height = width) {
  const material = project.materials?.[id];
  const source = checkedTile(material);
  const w = dimension(width);
  const h = dimension(height);
  const tile = Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) =>
    material.tile[Math.floor(y * source.height / h)][Math.floor(x * source.width / w)]).join(''));
  return updateMaterial(project, id, { tile });
}

export function paintMaterialPixel(project, id, x, y, hex) {
  const material = project.materials?.[id];
  const { width, height } = checkedTile(material);
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= width || y >= height) {
    throw new RangeError('Pixel is outside the texture.');
  }
  const color = validColor(hex);
  const palette = { ...material.palette };
  let symbol = Object.keys(palette).find((k) => palette[k].toLowerCase() === color);
  if (!symbol) {
    symbol = [...symbols].find((k) => !Object.hasOwn(palette, k));
    if (!symbol) throw new Error('This tile has reached the palette limit.');
    palette[symbol] = color;
  }
  const tile = [...material.tile];
  tile[y] = tile[y].slice(0, x) + symbol + tile[y].slice(x + 1);
  return updateMaterial(project, id, { palette, tile });
}

function referencesIn(value, id, out) {
  if (!value || typeof value !== 'object') return;
  for (const [key, member] of Object.entries(value)) {
    if (member === id && (key === 'material' || key.endsWith('Material'))) out.push([value, key]);
    if (member && typeof member === 'object') {
      if (key === 'materials' || key.endsWith('Materials')) {
        for (const [mode, material] of Object.entries(member)) if (material === id) out.push([member, mode]);
      }
      referencesIn(member, id, out);
    }
  }
}

export function removeMaterial(project, id, fallback) {
  if (!validId(id) || !Object.hasOwn(project.materials || {}, id)) return false;
  const references = [];
  for (const group of [project.geometry, project.surfaces, project.actions, project.nodes]) referencesIn(group, id, references);
  if (references.length && (!validId(fallback) || id === fallback || !Object.hasOwn(project.materials, fallback))) {
    throw new Error(`Material ${id} is in use. Choose a different material to replace it.`);
  }
  for (const [owner, key] of references) owner[key] = fallback;
  delete project.materials[id];
  return true;
}

function packedColor(r, g, b, a) {
  return '#' + [r, g, b, ...(a === 255 ? [] : [a])].map((n) => n.toString(16).padStart(2, '0')).join('');
}

function colorKey(r, g, b, a) {
  return a < 12 ? 'clear' : [r >> 4, g >> 4, b >> 4, a >> 5].join(',');
}

export function materialFromImageData(image, options = {}) {
  if (!image || !Number.isInteger(image.width) || !Number.isInteger(image.height) ||
      image.width < 1 || image.height < 1 || image.data?.length !== image.width * image.height * 4) {
    throw new TypeError('Expected RGBA image data.');
  }
  const width = dimension(options.width ?? 32);
  const height = dimension(options.height ?? width);
  const limit = Math.round(amount(options.maxColors ?? 64, 'Color limit', 2, symbols.length));
  const samples = [];
  const histogram = new Map();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sx = Math.floor((x + 0.5) * image.width / width);
      const sy = Math.floor((y + 0.5) * image.height / height);
      const at = 4 * (sx + sy * image.width);
      const sample = [...image.data.slice(at, at + 4)];
      const key = colorKey(...sample);
      const bucket = histogram.get(key) || { key, count: 0, sum: [0, 0, 0, 0] };
      bucket.count++;
      sample.forEach((v, channel) => { bucket.sum[channel] += v; });
      histogram.set(key, bucket);
      samples.push(key);
    }
  }
  const sorted = [...histogram.values()].sort((a, b) => (b.key === 'clear') - (a.key === 'clear') || b.count - a.count);
  const means = new Map(sorted.map(({ key, sum, count }) => [key, key === 'clear' ? [0, 0, 0, 0] : sum.map((n) => Math.round(n / count))]));
  const chosen = sorted.slice(0, limit).map(({ key }, index) => ({ key, symbol: symbols[index], rgba: means.get(key) }));
  const mapped = new Map(chosen.map(({ key, symbol }) => [key, symbol]));
  for (const { key } of sorted.slice(limit)) {
    const sample = means.get(key);
    let best = Infinity;
    for (const color of chosen) {
      const distance = color.rgba.reduce((sum, value, i) => sum + (value - sample[i]) ** 2 * (i === 3 ? 2 : 1), 0);
      if (distance < best) {
        best = distance;
        mapped.set(key, color.symbol);
      }
    }
  }
  const palette = Object.fromEntries(chosen.map(({ symbol, rgba }) => [symbol, packedColor(...rgba)]));
  const tile = Array.from({ length: height }, (_, y) => samples.slice(y * width, (y + 1) * width).map((id) => mapped.get(id)).join(''));
  return { ...options, tile, palette };
}
