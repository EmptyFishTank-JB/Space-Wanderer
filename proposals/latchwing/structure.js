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

function join(faces, a, b, material, shade, scale) {
  for (let i = 0; i < a.length; i++) {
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
  const outerOpening = hole.outerSegment || backSegment;
  // An outward taper links the actual hatch/port to the exterior segment.
  const inner = ring(segment,bottom,top);
  const last = ring(outerOpening,hole.outerBottom ?? bottom,hole.outerTop ?? top);
  join(faces,inner,last,window ? 'terminal_trim' : 'brushed_panel',undefined,1);

  const wallIn = (amount) => segment.map((p) => offset(p,outward,-amount));
  const wallOut = (amount) => segment.map((p) => offset(p,outward,amount));
  const [a,b] = segment;
  const tangent = norm(delta(b,a));
  const trim = window ? .067 : .10;
  const extended = [offset(a,tangent,-trim),offset(b,tangent,trim)];
  const frameFloor = Math.max(room.floor, bottom-trim);
  const border = ring(extended,frameFloor,Math.min(room.ceiling,top+trim),trim);
  const lip = ring(wallIn(.032),bottom,top,trim*.8);
  const reveal = ring(wallOut(.066),bottom,top,trim*.8);
  join(faces,border,lip,outer ? 'hazard_bevel' : 'brushed_panel',.83);
  join(faces,lip,reveal,'pressure_gasket',.72);

  if (window) {
    const pane = ring(wallOut(.071),bottom,top,trim*.8);
    faces.push(face('laminated_glass',pane,.9));
  } else if (bottom > room.floor + EPS) {
    faces.push(face('floor_tread',[...inner.slice(0,2),last[1],last[0]],.9));
  }
}

export function chamberFaces(room, portals, hullOpenings) {
  const { outline, floor, ceiling, floorMaterial, wallMaterial } = room;
  const faces = [
    ...plate(outline.map((p) => at(p,floor)),outline.map((p) => at(p,floor-THICKNESS.floor)),
      floorMaterial,'brushed_panel',.91,.9),
    ...plate(outline.map((p) => at(p,ceiling)),outline.map((p) => at(p,ceiling+THICKNESS.overhead)),
      'graphite','brushed_panel',.79),
  ];
  const cutouts = [
    ...portals.filter((p) => p.a === room.id || p.b === room.id).map((p) => ({ ...p, bottom: floor, top: p.height })),
    ...hullOpenings.filter((p) => p.room === room.id),
  ];
  // Room outlines are counterclockwise in ship coordinates.
  outline.forEach((a,i) => {
    const b = outline[(i+1)%outline.length];
    const t = norm(delta(b,a));
    const outward = [t[1],-t[0]];
    const shared = cutouts.some((p) => p.b != null && span(a,b,p.segment));
    const depth = shared ? THICKNESS.partition*.5 : THICKNESS.cladding;
    const inner = shared ? -depth-.006 : -.006;
    const holes = cutouts.map((p) => ({ ...p, range: span(a,b,p.segment) })).filter((p) => p.range)
      .sort((p,q) => Math.min(...p.range) - Math.min(...q.range));
    const edge = (x,y) => mix(a,b,x).map((p,k) => p + outward[k]*y);
    const add = (start,end,low,high) => {
      if (end - start <= EPS || high - low <= EPS) return;
      const front = ring([edge(start,inner),edge(end,inner)],low,high);
      const rear = ring([edge(start,depth),edge(end,depth)],low,high);
      // The exposed cabin skin and the return caps give each edge volume.
      // The outer hull already provides the back skin on perimeter runs.
      faces.push(face(wallMaterial,front,undefined,.74));
      join(faces,front,rear,'brushed_panel',.74);
      // Shared bulkheads get their rear skin from the adjoining room.
    };
    let cursor = 0;
    for (const h of holes) {
      const [u,v] = [...h.range].sort((x,y) => x-y);
      add(cursor,u,floor,ceiling);
      add(u,v,floor,h.bottom);
      add(u,v,h.top,ceiling);
      const outerSegment = h.outerSegment && (h.range[0] > h.range[1] ? [...h.outerSegment].reverse() : h.outerSegment);
      aperture(faces,{...h,outerSegment},[edge(u,inner),edge(v,inner)],outward,room,
        [edge(u,shared ? 0 : depth),edge(v,shared ? 0 : depth)]);
      cursor = v;
    }
    add(cursor,1,floor,ceiling);
  });
  return faces;
}

// Two beveled door leaves meeting on the portal centerline. Each leaf can
// travel along the wall into its own pocket. Coordinates stay room-relative.
export function hatchLeaves(hatch, thickness, material) {
  const [a,b] = hatch.segment;
  const tangent = norm(delta(b,a));
  const outward = [tangent[1],-tangent[0]];
  const middle = mix(a,b,.5);
  const leaves = [];
  const low = (hatch.bottom ?? 0) + .016;
  const high = (hatch.top ?? hatch.height) - .032;
  for (const side of [0,1]) {
    const start = side ? middle : offset(a,tangent,.015);
    const end = side ? offset(b,tangent,-.015) : middle;
    const shift = (s,t) => s.map((p) => offset(p,outward,t));
    const edge = ring([start,end],low,high,.053);
    const inner = ring([offset(start,tangent,.015),offset(end,tangent,-.015)],low+.014,high-.014,.045);
    const rimA = edge.map((p) => offset(p,[...outward,0],thickness*.27));
    const rimB = edge.map((p) => offset(p,[...outward,0],-thickness*.27));
    const front = inner.map((p) => offset(p,[...outward,0],thickness/2));
    const back = inner.map((p) => offset(p,[...outward,0],-thickness/2));
    const faces = [face(material,front,.91),face(material,[...back].reverse(),.83)];
    join(faces,front,rimA,'hazard_bevel',.95);
    join(faces,rimA,rimB,'pressure_gasket',.74);
    join(faces,rimB,back,'hazard_bevel',.88);
    const marked = [mix(start,end,.26),mix(start,end,.74)];
    for (const d of [-1,1]) {
      const skin = shift(marked,d*(thickness*.5+.002));
      const grip = shift(marked,d*(thickness*.5+.04));
      faces.push(...plate(ring(grip,low+.91,low+1.02,.027),ring(skin,low+.91,low+1.02,.027),
        'hazard_bevel','terminal_trim',.94));
      faces.push(face('brushed_panel',ring(skin,high-.48,high-.2,.018),.79));
    }
    leaves.push({ faces, travel: [...tangent.map((v) => (side ? 1 : -1)*v*(Math.hypot(...delta(b,a))*.49)),0] });
  }
  return leaves;
}
