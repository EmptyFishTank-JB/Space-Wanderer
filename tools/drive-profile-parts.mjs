// The parts of a driving frame, for tools/drive-profile.mjs: which of the game's methods are wrapped as which part (wrapParts, run in the page), and a V8 profile's samples
// sorted into the same parts by file and function (rankProfile, run in Node). Loaded by both sides: no Node module in it.

/**
 * The methods wrapped, by part: [module, class export, methods, part, absorb]. A method a class does not have of its own is skipped (the list outlives renames quietly: the count wrapped
 * is printed). Parts nest; the innermost open part takes the time, but an absorbing part (the aft camera's second view) takes in everything it calls.
 */
export const PART_METHODS = [
  ['/src/flight/render.js', 'SpaceRenderer', ['drawSky', 'skyFill'], 'sky'],
  ['/src/flight/render-post.js', 'GraphicsRenderer', ['drawSky'], 'sky'],
  ['/src/flight/render.js', 'SpaceRenderer', ['worlds', 'sphere', 'orbits', 'wells'], 'worlds'],
  ['/src/flight/render-post.js', 'GraphicsRenderer', ['worlds', 'worldsSpan', 'drawRunOnCard'], 'worlds'],
  ['/src/flight/render.js', 'SpaceRenderer', ['ground'], 'ground'],
  ['/src/flight/render-post.js', 'GraphicsRenderer', ['groundCard', 'groundLate', 'groundPlan', 'groundNumbers', 'terrainDraw', 'unifiedGround', 'terrainPick'], 'ground'],
  ['/src/flight/gpu-ground-draw.js', 'GpuGround', ['draw', 'drawGround'], 'ground'],
  ['/src/flight/gpu-terrain-draw.js', 'GpuTerrain', ['draw', 'drawTerrain', 'heights'], 'ground'],
  ['/src/flight/render.js', 'SpaceRenderer', ['detail', 'rocks'], 'scatter'],
  ['/src/flight/render-post.js', 'GraphicsRenderer', ['detail', 'scatterOnCard', 'herdsLate'], 'scatter'],
  ['/src/flight/gpu-flora.js', 'GpuFlora', ['prepare', 'draw', 'bakeSome'], 'scatter'],
  ['/src/flight/render.js', 'SpaceRenderer', ['model', 'station'], 'models'],
  ['/src/flight/render-post.js', 'GraphicsRenderer', ['sceneOnCard', 'model'], 'models'],
  ['/src/flight/gpu-models-draw.js', 'GpuModels', ['draw', 'drawScene', 'sendInstances', 'sendSkins'], 'models'],
  ['/src/flight/gpu-models-draw.js', 'GpuModels', ['feedTiles'], 'cab'],
  ['/src/flight/render.js', 'SpaceRenderer', ['shadows', 'shadowCasts'], 'shadows'],
  ['/src/flight/render-post.js', 'GraphicsRenderer', ['shadows'], 'shadows'],
  ['/src/flight/render-post.js', 'GraphicsRenderer', ['cloudsOnCard', 'shadowOnCard'], 'clouds'],
  ['/src/flight/render-post.js', 'GraphicsRenderer', ['seaOnCard', 'lakesOnCard', 'underOver'], 'sea'],
  ['/src/flight/render-post.js', 'GraphicsRenderer', ['cityOnCard', 'lightsOnCard', 'cloudFadeOnCard', 'gradeOnCard', 'halos', 'spotlight'], 'lights'],
  ['/src/flight/render-post.js', 'GraphicsRenderer', ['wxFrame', 'precipOnCard'], 'weather'],
  ['/src/flight/render.js', 'SpaceRenderer', ['cockpit'], 'cab'],
  ['/src/flight/render-post.js', 'GraphicsRenderer', ['cabOnCard', 'cockpit'], 'cab'],
  ['/src/flight/render-post.js', 'GraphicsRenderer', ['flushLayers', 'dust', 'plumes', 'beams', 'splashes'], 'layers'],
  ['/src/flight/render-post.js', 'GraphicsRenderer', ['gpuTail', 'postOnCard', 'coverEnd'], 'post'],
  ['/src/flight/card-feed.js', 'CardFeed', ['frame'], 'feed', true],
  // (a giant's air on the card, and the picture's own passes, each a part of its own: listed after the frame's parts, so they are the innermost where they nest)
  ['/src/flight/gpu-air-draw.js', 'GpuAir', ['march'], 'air march'],
  ['/src/flight/gpu-air-draw.js', 'GpuAir', ['over'], 'air over'],
  ['/src/flight/gpu-air-draw.js', 'GpuAir', ['bolts', 'wisps'], 'air fx'],
  ['/src/render/gpu/post-gl.js', 'GpuPost', ['bloom', 'bloomHdr', 'glare', 'eye', 'boundary', 'haze', 'shafts', 'dof', 'ao', 'fxaa', 'sharpen', 'motionBlur', 'downsample'], 'post fx'],
  ['/src/render/gpu/post-gl.js', 'GpuPost', ['filmLook'], 'film look'],
  ['/src/render/gpu/compose-gl.js', 'GpuCompose', ['present', 'quant', 'tone'], 'present'],
  ['/src/render/gpu/compose-gl.js', 'GpuCompose', ['overlay', 'overlayTex', 'blendList', 'opaque'], 'compose'],
];

/** Wrap the parts' methods with the section timer T (createSectionTimer), and the flight renderer's whole render as 'render' (what of it no part takes). Returns the names wrapped. */
export async function wrapParts(T, pilot) {
  const done = [];
  for (const [url, cls, methods, part, absorb] of PART_METHODS) {
    let C = null;
    try { C = (await import(url))[cls]; } catch { C = null; }
    if (!C || !C.prototype) continue;
    for (const m of methods) if (T.wrap(C.prototype, m, part, !!absorb)) done.push(`${cls}.${m}`);
  }
  const R = pilot && pilot.renderer;
  if (R && typeof R.render === 'function' && !R.render.__sectionOf) {
    const f = R.render, w = function (...a) { T.enter('render'); try { return f.apply(this, a); } finally { T.leave(); } };
    w.__sectionOf = f; R.render = w; done.push('renderer.render');
  }
  return done;
}

/** A sampled function's part (by its file, then a few functions by name), or 'other'. */
const FILE_PARTS = [
  [/flight\/(gpu-ground|ground|grain)[.-]/, 'ground'], [/flight\/(gpu-terrain|terrain|landforms|terrain3|drylands|geology|cubesphere|gpu-fine-map)/, 'ground'],
  [/flight\/(scatter|rocks|flora|gpu-flora|herds|gpu-herds)/, 'scatter'],
  [/flight\/(gpu-models|models|builtmesh)|vehicles\/|models\//, 'models'], [/flight\/(roverbody|beetle)/, 'beetle'],
  [/flight\/(rover-cab|roverscreens|glasshud|cab-art|feed-tiles|cockpit)/, 'cab'], [/flight\/(card-feed|rover-feed)/, 'feed'],
  [/render\/gpu\/(post-gl|compose-gl|frame)|render\/(tone|hdr-look)/, 'post'], [/flight\/(gpu-clouds|gpu-cloud|weather|wx-|sea-draw)/, 'clouds'],
  [/flight\/(gpu-sea|sea|gpu-ocean|gpu-lakes|lakes|rivers|gpu-under|coast|shore)/, 'sea'], [/flight\/(gpu-sky|haze|atmosphere)|render\/sky/, 'sky'],
  [/flight\/(hud|glass|hudelements|hudfont|hudgrid|hudstate|hudtiles|hudworld|landing-)|ui\/pilot\/hud|render\/ui/, 'hud'],
  [/flight\/(craft|rockdrive|beetle-ride|beetle-suspension|driver|roverlock|roverwalk)/, 'step'], [/audio\//, 'audio'],
  [/flight\/render(-post)?\.js/, 'renderer'], [/ui\/pilot/, 'pilot'],
];
const FN_PARTS = [[/^frameRecords$/, 'ground records'], [/^(staticTris|crispVerts|groundGrids|grids|ringOf)$/, 'ground statics'], [/^cloudShadeField$/, 'clouds'], [/^drawSky$/, 'sky'], [/^(beetlePosed|rigFor|posePoly|btOf|bakeDynamic)$/, 'beetle'],
  [/^(texSubImage2D|texImage2D|bufferSubData|bufferData|drawArrays|drawElements|drawArraysInstanced|drawElementsInstanced|uniform\w+|bindTexture|activeTexture|useProgram|bindFramebuffer|bindVertexArray|viewport|clear|enable|disable|blendFunc|depthFunc|colorMask|depthMask|vertexAttribPointer|enableVertexAttribArray|texParameteri|getUniformLocation|scissor|readBuffer|drawBuffers|blitFramebuffer|getExtension|bindBuffer|pixelStorei|beginQuery|endQuery|createQuery|getQueryParameter|deleteQuery|getParameter)$/, 'gl calls'],
  [/^\(garbage collector\)$/, 'gc']];
export function partOfFrame(cf) {
  const fn = cf.functionName || '', url = cf.url || '';
  for (const [re, part] of FN_PARTS) if (re.test(fn)) return part;
  if (/tools\/|section-timer/.test(url)) return 'profiler';
  for (const [re, part] of FILE_PARTS) if (re.test(url)) return part;
  return url ? 'other' : fn.startsWith('(') ? fn : 'native';
}

/** A V8 .cpuprofile's samples inside the game's frame (src/render/app.js frame), less the calls that wait on the card, by part: { totalMs, parts: [[part, { ms, share, top }]] }. */
export function rankProfile(p) {
  const byId = new Map(p.nodes.map((n) => [n.id, n])), parent = new Map();
  for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const WAIT = /^(drawImage|getError|finish|readPixels|getImageData|\(program\)|\(idle\))$/, inFrame = new Map();
  const frameOf = (id) => { if (inFrame.has(id)) return inFrame.get(id); let v = false; for (let k = id; k; k = parent.get(k)) { const c = byId.get(k).callFrame; if (c.functionName === 'frame' && /render\/app\.js/.test(c.url)) { v = true; break; } } inFrame.set(id, v); return v; };
  const parts = new Map(), fns = new Map();
  let total = 0;
  for (let i = 0; i < p.samples.length; i++) {
    const n = byId.get(p.samples[i]), dt = (p.timeDeltas[i] || 0) / 1000;
    if (!n || WAIT.test(n.callFrame.functionName) || !frameOf(n.id)) continue;
    // (a native GL call or the collector is charged to its own part; a JS function to its file's)
    const part = partOfFrame(n.callFrame);
    total += dt; parts.set(part, (parts.get(part) || 0) + dt);
    const k = `${part}|${n.callFrame.functionName || '(anon)'} ${(n.callFrame.url || '').replace(/^.*\/(src|tools)\//, '')}:${n.callFrame.lineNumber + 1}`;
    fns.set(k, (fns.get(k) || 0) + dt);
  }
  const out = [...parts].sort((a, b) => b[1] - a[1]).map(([part, ms]) => [part, { ms, share: total ? ms / total : 0, top: [...fns].filter(([k]) => k.startsWith(`${part}|`)).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => [k.slice(part.length + 1), v]) }]);
  return { totalMs: Math.round(total), parts: out };
}
