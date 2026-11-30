// Mesh helpers for the Latchwing proposal. The authored apertures are the
// inner clear openings and the room polygons are the walkable inner faces.
const EPS = .001;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const delta = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const norm = (a) => {
  const length = Math.hypot(...a) || 1;
  return a.map((v) => v / length);
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const offset = (a, b, t = 1) => a.map((v, i) => v + b[i] * t);
const at = (p, z) => [p[0], p[1], z];
const face = (material, vertices, shade, scale) => ({ material, vertices, shade, scale });

export const THICKNESS = {
  partition: .16,
  cladding: .22,
  floor: .14,
  overhead: .13,
  pressureDoor: .14,
  collarDoor: .19,
};

function span(a, b, [p, q]) {
  const d = delta(b, a);
  const distance2 = dot(d, d);
  const r = [p, q].map((x) => dot(delta(x, a), d) / distance2);
  if (r.some((v, i) => v < -EPS || v > 1 + EPS || Math.hypot(...delta(mix(a,b,v),[p,q][i])) > EPS)) return null;
  return r.map((v) => Math.max(0, Math.min(1, v)));
}

function ring(segment, bottom, top, clip = 0) {
  const [a,b] = segment;
  const side = norm(delta(b,a));
  const x = offset(a,side,clip), y = offset(b,side,-clip);
  return clip > 0 ? [at(x,bottom),at(y,bottom),at(b,bottom+clip),at(b,top-clip),
    at(y,top),at(x,top),at(a,top-clip),at(a,bottom+clip)]
    : [at(a,bottom),at(b,bottom),at(b,top),at(a,top)];
}

function join(faces, a, b, material, shade, scale, skip = -1) {
  for (let i = 0; i < a.length; i++) {
    if (i === skip) continue;
    const j = (i+1) % a.length;
    faces.push(face(material, [a[i],a[j],b[j],b[i]], shade, scale));
  }
}

function plate(front, back, material, edge = material, shade, scale) {
  const faces = [face(material, front, shade, scale), face(material, [...back].reverse(), shade, scale)];
  join(faces, front, back, edge, shade, scale);
  return faces;
}

// A six-face box or a fully chamfered solid with six panels, twelve edge
// facets and eight corner facets. Use bevel:false for thin decals/gauges.
export function partFaces(part) {
  const { box, material, shade, scale, vertices, bevel } = part;
  if (!box) {
    if (!part.depth) return [part];
    const raw = norm(cross(delta(vertices[1],vertices[0]),delta(vertices[2],vertices[0])));
    const n = part.facing && dot(raw,delta(part.facing,vertices[0])) < 0 ? raw.map((v) => -v) : raw;
    return [part, ...plate(vertices, vertices.map((p) => offset(p,n,-part.depth)), part.edgeMaterial || 'terminal_trim').slice(1)];
  }
  const lo = box.slice(0,3), hi = box.slice(3);
  const length = Math.min(...delta(hi,lo));
  const amount = (bevel === false || length < .035) ? 0 : Math.min(bevel ?? .055, length * .24);
  const pt = (extremes, axes) => extremes.map((v,k) => v ? hi[k] - (axes.includes(k) ? amount : 0) : lo[k] + (axes.includes(k) ? amount : 0));
  const faces = [];
  for (let k = 0; k < 3; k++) {
    const [u,v] = [0,1,2].filter((n) => n !== k);
    for (const side of [0,1]) {
      const corners = [[0,0],[1,0],[1,1],[0,1]].map(([s,t]) => {
        const p = [0,0,0];
        p[k]=side; p[u]=s; p[v]=t;
        return pt(p,[u,v]);
      });
      faces.push(face(material,corners,shade,scale));
    }
  }
  if (!amount) return faces;
  const edge = part.edgeMaterial || material;
  for (let k = 0; k < 3; k++) {
    const [u,v] = [0,1,2].filter((n) => n !== k);
    for (const s of [0,1]) for (const t of [0,1]) {
      const a=[0,0,0], b=[0,0,0];
      a[u]=b[u]=s; a[v]=b[v]=t; b[k]=1;
      faces.push(face(edge,[pt(a,[k,u]),pt(b,[k,u]),pt(b,[k,v]),pt(a,[k,v])],shade,scale));
    }
  }
  for (const x of [0,1]) for (const y of [0,1]) for (const z of [0,1]) {
    const p=[x,y,z];
    faces.push(face(edge,[pt(p,[0,1]),pt(p,[1,2]),pt(p,[0,2])],shade,scale));
  }
  return faces;
}

function aperture(faces, hole, segment, outward, room, backSegment) {
  const { bottom, top, window, outer } = hole;
  const wallIn = (points, amount) => points.map((p) => offset(p,outward,-amount));
  const [a,b] = segment;
  const tangent = norm(delta(b,a));
  const trim = window ? (hole.frame ?? .067) : .10;
  const extended = [offset(a,tangent,-trim),offset(b,tangent,trim)];
  const border = ring(wallIn(extended,.011),Math.max(room.floor,bottom-trim),Math.min(room.ceiling,top+trim),trim);
  const lip = ring(wallIn(segment,.032),bottom,top,trim*.8);
  const last = ring(hole.outerSegment || backSegment,hole.outerBottom ?? bottom,hole.outerTop ?? top,trim*.26);
  const seal = lip.map((p, i) => mix(p,last[i],window ? .26 : .51));

  // Each finish covers a separate section of the reveal. Continue a shared
  // portal only to its center plane, where the other room's reveal begins.
  const sill = window ? -1 : 0;
  join(faces,border,lip,outer ? 'hazard_bevel' : 'brushed_panel',.83,undefined,sill);
  join(faces,lip,seal,'pressure_gasket',.72,undefined,sill);
  join(faces,seal,last,window ? 'terminal_trim' : 'brushed_panel',undefined,1,sill);

  if (window && !hole.outerFaces?.length) faces.push(face('laminated_glass',last,.9));
}

function cross2(a,b) { return a[0]*b[1]-a[1]*b[0]; }

function intersection(a,b,c,d) {
  const u=delta(b,a), v=delta(d,c);
  const det=cross2(u,v);
  return Math.abs(det) < EPS ? b : offset(a,u,cross2(delta(c,a),v)/det);
}

function planarCut(outline) {
  const area = outline.reduce((sum,p,i) => sum + cross2(p,outline[(i+1)%outline.length]),0);
  const points = area < 0 ? [...outline].reverse() : outline;
  return points.map((p,i) => {
    const t = norm(delta(points[(i+1)%points.length],p));
    return (v) => cross2(t,delta(v.slice(0,2),p));
  });
}

function horizontalShell(room, material, z, depth, openings, thresholds = []) {
  const outline = room.outline;
  const skin = outline.map((p) => at(p,z));
  const back = outline.map((p) => at(p,z+depth));
  const cuts = [...openings.map((p) => planarCut(p.outline)),...thresholds.map((t) => t.planes)];
  const skinPanels = cuts.reduce((panels,cut) => panels.flatMap((f) => subtractPrism(f,cut)),[skin]);
  const backPanels = cuts.reduce((panels,cut) => panels.flatMap((f) => subtractPrism(f,cut)),[back]);
  const shade = depth < 0 ? .91 : .78;
  const faces = [...skinPanels,...backPanels].map((vertices) =>
    ({ ...face(material,vertices,shade,.9),textureVertices:skin }));
  join(faces,skin,back,'titanium',.77);
  for (const p of openings) {
    const rim = p.outline.map((q) => at(q,z));
    const throat = p.outline.map((q) => at(q,z+depth*.38));
    const far = p.outline.map((q) => at(q,z+depth));
    join(faces,rim,throat,'titanium',.91);
    join(faces,throat,far,'shield_seal',.82);
    if (!p.outerFaces?.length) faces.push(face('optical_glass',far,.88));
  }
  return faces;
}

export function chamberFaces(room, portals, hullOpenings, thresholds = [], planes = {}) {
  const { outline, floor, ceiling, floorMaterial, wallMaterial } = room;
  const faces = [
    ...horizontalShell(room,floorMaterial,floor,-THICKNESS.floor,
      (planes.deck || []).filter((p) => p.room === room.id),
      thresholds.filter((p) => p.rooms.includes(room.id))),
    ...horizontalShell(room,'graphite',ceiling,THICKNESS.overhead,
      (planes.overhead || []).filter((p) => p.room === room.id)),
  ];
  const cutouts = [
    ...portals.filter((p) => p.a === room.id || p.b === room.id).map((p) => {
      const pocket = p.seal === 'inner' ? p.segment.map((point, i) => i === 1 ? offset(point,norm(delta(point,p.segment[0])),.18) : point) : null;
      return { ...p, segment:pocket || p.segment, back:pocket ? p.segment : undefined, bottom:floor, top:p.height };
    }),
    ...hullOpenings.filter((p) => p.room === room.id),
  ];
  // Miter the visible wall liners at every corner. Jambs and window tunnels
  // make up the exposed edge thickness of this continuous cabin shell.
  const edges = outline.map((a,i) => {
    const b = outline[(i+1)%outline.length];
    const t = norm(delta(b,a));
    const outward = [t[1],-t[0]];
    const shared = cutouts.some((p) => p.b != null && span(a,b,p.segment));
    const depth = shared ? THICKNESS.partition*.5 : THICKNESS.cladding;
    const inner = shared ? -depth-.006 : -.006;
    return {a,b,outward,shared,depth,inner,front:[offset(a,outward,inner),offset(b,outward,inner)]};
  });
  edges.forEach(({a,b,outward,shared,depth,inner,front},i) => {
    const before = edges[(i+edges.length-1)%edges.length];
    const after = edges[(i+1)%edges.length];
    const miterStart = intersection(...before.front,...front);
    const miterEnd = intersection(...front,...after.front);
    const holes = cutouts.map((p) => ({ ...p, range: span(a,b,p.segment) })).filter((p) => p.range)
      .sort((p,q) => Math.min(...p.range) - Math.min(...q.range));
    const edge = (x,y) => mix(a,b,x).map((p,k) => p + outward[k]*y);
    const add = (start,end,low,high) => {
      if (end - start <= EPS || high - low <= EPS) return;
      const startAt = start <= EPS ? miterStart : edge(start,inner);
      const endAt = end >= 1-EPS ? miterEnd : edge(end,inner);
      faces.push(face(wallMaterial,ring([startAt,endAt],low,high),undefined,.74));
    };
    let cursor = 0;
    for (const h of holes) {
      const [u,v] = [...h.range].sort((x,y) => x-y);
      add(cursor,u,floor,ceiling);
      add(u,v,floor,h.bottom);
      add(u,v,h.top,ceiling);
      const outerSegment = h.outerSegment && (h.range[0] > h.range[1] ? [...h.outerSegment].reverse() : h.outerSegment);
      // The modeled docking collar supplies the long part of the tunnel.
      const collarJoin = h.outer && outerSegment ? [edge(u,0),edge(v,0)].map((p,k) => mix(p,outerSegment[k],.105)) : null;
      const throat = h.back && (h.range[0] > h.range[1] ? [...h.back].reverse() : h.back);
      aperture(faces,{...h,outerSegment:h.outer ? collarJoin : outerSegment},[edge(u,inner),edge(v,inner)],outward,room,
        throat || [edge(u,shared ? 0 : depth),edge(v,shared ? 0 : depth)]);
      cursor = v;
    }
    add(cursor,1,floor,ceiling);
  });
  return faces;
}

// Two beveled leaves on parallel tracks. Both telescope into the wide
// starboard pocket, since the hull has no room for a port-side pocket.
export function hatchLeaves(hatch, thickness, material) {
  const [a,b] = hatch.segment;
  const tangent = norm(delta(b,a));
  const outward = [tangent[1],-tangent[0]];
  const middle = mix(a,b,.5);
  const leaves = [];
  const width = Math.hypot(...delta(b,a));
  const track = thickness * .26;
  const leafDepth = thickness * .45;
  const low = (hatch.bottom ?? 0) + .016;
  const high = (hatch.top ?? hatch.height) - .032;
  for (const side of [0,1]) {
    const trackShift = (side ? 1 : -1)*track;
    const start = offset(side ? middle : offset(a,tangent,.015),outward,trackShift);
    const end = offset(side ? offset(b,tangent,-.015) : middle,outward,trackShift);
    const shift = (s,t) => s.map((p) => offset(p,outward,t));
    const edge = ring([start,end],low,high,.053);
    const inner = ring([offset(start,tangent,.015),offset(end,tangent,-.015)],low+.014,high-.014,.045);
    const rimA = edge.map((p) => offset(p,[...outward,0],leafDepth*.27));
    const rimB = edge.map((p) => offset(p,[...outward,0],-leafDepth*.27));
    const front = inner.map((p) => offset(p,[...outward,0],leafDepth/2));
    const back = inner.map((p) => offset(p,[...outward,0],-leafDepth/2));
    const faces = [face(material,front,.91),face(material,[...back].reverse(),.83)];
    join(faces,front,rimA,'hazard_bevel',.95);
    join(faces,rimA,rimB,'pressure_gasket',.74);
    join(faces,rimB,back,'hazard_bevel',.88);
    const marked = [mix(start,end,.26),mix(start,end,.74)];
    for (const d of [-1,1]) {
      const skin = shift(marked,d*(leafDepth*.5+.002));
      const protrusion = d === (side ? -1 : 1) ? .004 : .010;
      const grip = shift(marked,d*(leafDepth*.5+protrusion));
      faces.push(...plate(ring(grip,low+.91,low+1.02,.027),ring(skin,low+.91,low+1.02,.027),
        'hazard_bevel','terminal_trim',.94));
      faces.push(face('brushed_panel',ring(skin,high-.48,high-.2,.018),.79));
    }
    leaves.push({ faces, travel: [...tangent.map((v) => v*(width*(side ? .5 : 1)+.018)),0] });
  }
  return leaves;
}

// Mating lofts share volume where the work pod and nacelle mounts meet the
// pressure spine. Subtract the occupied cabin from the exterior shell, keeping
// the exposed part of each plate and its original material projection.
function splitFace(vertices, signed) {
  const inside = [], outside = [];
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i], b = vertices[(i+1)%vertices.length];
    const sa = signed(a), sb = signed(b);
    (sa >= 0 ? inside : outside).push(a);
    if ((sa >= 0) !== (sb >= 0)) {
      const point = mix(a,b,sa/(sa-sb));
      inside.push(point);
      outside.push(point);
    }
  }
  return { inside, outside };
}

function hasArea(vertices) {
  if (vertices.length < 3) return false;
  for (let i = 1; i+1 < vertices.length; i++) {
    if (Math.hypot(...cross(delta(vertices[i],vertices[0]),delta(vertices[i+1],vertices[0]))) > .000001) return true;
  }
  return false;
}

function subtractPrism(vertices, planes) {
  if (planes.some((signed) => vertices.every((p) => signed(p) < 0))) return [vertices];
  const fragments = [];
  let remaining = vertices;
  for (const signed of planes) {
    const { inside, outside } = splitFace(remaining,signed);
    if (hasArea(outside)) fragments.push(outside);
    if (!hasArea(inside)) return fragments;
    remaining = inside;
  }
  return fragments;
}

export function exteriorFaces(parts, rooms) {
  const clearance = .012;
  const prisms = rooms.map((room) => [
    (p) => p[2]-room.floor+clearance,
    (p) => room.ceiling+clearance-p[2],
    ...room.outline.map((a,i) => {
      const t = norm(delta(room.outline[(i+1)%room.outline.length],a));
      return (p) => cross2(t,delta(p.slice(0,2),a))+clearance;
    }),
  ]);
  return parts.flatMap((part) => partFaces(part).flatMap((f) => {
    let pieces = [f.vertices];
    for (const planes of prisms) pieces = pieces.flatMap((piece) => subtractPrism(piece,planes));
    return pieces.map((vertices) => ({ ...f, vertices, source: part.id, textureVertices: f.vertices }));
  }));
}

// Each threshold owns a single flush strip. The adjacent cabin floor faces
// are cut to its edge, so the strip and deck never share visible pixels.
export function deckThresholds(portals, outer) {
  const pending = [...portals, outer];
  return pending.map((p) => {
    const [a,b] = p.segment;
    const t = norm(delta(b,a));
    const n = [t[1],-t[0]];
    const inside = p.outer ? 0 : -.15;
    const outside = .15;
    const outline = [offset(a,n,inside),offset(a,n,outside),offset(b,n,outside),offset(b,n,inside)];
    const z = p.bottom ?? 0;
    const planes = outline.map((point,i) => {
      const tangent = norm(delta(outline[(i+1)%outline.length],point));
      return (v) => cross2(tangent,delta(v.slice(0,2),point));
    });
    return {
      id:p.id, rooms:p.outer ? [p.room] : [p.a,p.b], planes,
      faces:plate(outline.map((q) => at(q,z)),outline.map((q) => at(q,z-.095)),
        'threshold_tread','shutter_drum',.91),
    };
  });
}

export function pressureSeals(hatch, thickness) {
  const [a,b] = hatch.segment;
  const t = norm(delta(b,a));
  const n = [t[1],-t[0]];
  const middle = mix(a,b,.5);
  const stripe = (p,w) => [offset(p,t,-w*.5),offset(p,t,w*.5)];
  const top = hatch.height;
  const bands = [
    { segment:stripe(middle,.076), bottom:0, top },
    { segment:[a,b], bottom:top-.093, top },
    { segment:[a,b], bottom:0, top:.063 },
    { segment:[a,offset(a,t,.081)], bottom:.035, top:top-.055 },
    { segment:[offset(b,t,-.081),b], bottom:.035, top:top-.055 },
  ];
  // Compressible perimeter and center seals back the two staggered leaves
  // while latched. They retract before either sliding rail leaves its stop.
  return bands.flatMap(({ segment,bottom,top }) => {
    const edge = (d) => ring(segment.map((p) => offset(p,n,d)),bottom,top);
    return plate(edge(thickness*.22),edge(-thickness*.22),'pressure_gasket','shutter_drum',.73);
  });
}

export function rollerShutter(window) {
  const { segment, bottom, top } = window;
  const [a,b] = segment;
  const t = norm(delta(b,a));
  const n = window.normal || [t[1],-t[0]];
  const width = Math.hypot(...delta(b,a));
  const to = (u,d,z) => at(offset(offset(a,t,u),n,d),z);
  const slab = (x0,x1,d0,d1,z0,z1,material,edge = material) => plate(
    [to(x0,d0,z0),to(x1,d0,z0),to(x1,d0,z1),to(x0,d0,z1)],
    [to(x0,d1,z0),to(x1,d1,z0),to(x1,d1,z1),to(x0,d1,z1)],material,edge,
  );
  const sill = bottom-.004;
  const axisZ = bottom-.057;
  const axisD = -.053;
  const radius = .066;
  const roll = (u) => Array.from({length:10},(_,i) => {
    const x = i*Math.PI/5;
    return to(u,axisD+Math.cos(x)*radius,axisZ+Math.sin(x)*radius);
  });
  const fixed = plate(roll(-.019),roll(width+.019),'shutter_drum','shutter_drum',.88);
  for (const x of [-.018,width-.014]) {
    fixed.push(...slab(x,x+.035,-.089,-.011,sill,top+.009,'shutter_drum','brushed_panel'));
    fixed.push(...slab(x-.011,x+.046,-.103,-.018,axisZ-.04,axisZ+.04,'shutter_drum','brushed_panel'));
  }
  const moving = [];
  const height = top-sill;
  const count = Math.ceil(height/.085);
  for (let i = 0; i < count; i++) {
    const z0 = sill+i*height/count;
    const z1 = sill+(i+1)*height/count;
    moving.push(...slab(.001,width-.001,-.071,-.049,z0,z1,'shutter_rib'));
    moving.push(...slab(.002,width-.002,-.076,-.071,z1-.014,z1-.004,'shutter_drum'));
  }
  moving.push(...slab(0,width,-.084,-.046,top-.035,top+.006,'shutter_drum','brushed_panel'));
  return { fixed,moving,height,cutZ:sill };
}

// Each horizontal cover follows its pane's clear outline. Aft-to-fore
// travel reveals the slats from the cassette while the glass stays fixed.
export function flatShutter(window, above) {
  const { outline,z } = window;
  const min = Math.min(...outline.map(([x]) => x));
  const max = Math.max(...outline.map(([x]) => x));
  const far = z+(above ? .045 : -.045);
  const front = outline.map((p) => at(p,far));
  const back = outline.map((p) => at(p,far+(above ? .018 : -.018)));
  return { moving:plate(front,back,'shutter_rib','shutter_drum',.92,.9),min,max };
}

// Apply the same canopy fit to the outside, room faces and eyepoint after
// moving the shutter parts. The rest of the deck remains in its own frame.
export function fitCanopy([x,y,z], profile) {
  if (!profile) return [x,y,z];
  const w = Math.max(0,Math.min(1,(x-profile.start)/(profile.end-profile.start)));
  const roof = Math.max(0,Math.min(1,(z-1.05)/1.9));
  return [x+w*(profile.deck-profile.rake*z),y*(1-w*profile.roofTaper*roof),z];
}
