// A texture (or set of them) a pass keeps at the frame's size, for two sizes at once: the main view's and a second view's (the Beetle's aft camera, src/flight/card-feed.js, 80 x 45,
// drawn between the main view's frames). Kept one size only, each feed draw made it again twice (the feed's size, then the view's): textures and framebuffers made and let go
// of about 7 times a second, each new framebuffer's completeness asked of the GPU process (a round trip). Here the other size stays as a spare and the two swap.

/** How many times a set was made, all kinds together (the tests' and the tools' count: none made in a steady run, whatever the feed does). */
export const sizePairStats = { made: 0 };

/**
 * holder[field] for size (w, h, and any more of `more`: a format): the current set if it is that size, else the spare (holder[field + 'Spare']) if it is (the two swap), else one made
 * by make() (the old spare let go by drop(set), the current one kept as the spare). A set carries its own w and h (and `more` its fmt, ...): make() returns them on it.
 */
export function sizedPair(holder, field, w, h, make, drop, more = null) {
  const fits = (s) => s && s.w === w && s.h === h && (!more || Object.keys(more).every((k) => s[k] === more[k]));
  const cur = holder[field], spareKey = `${field}Spare`;
  if (fits(cur)) return cur;
  const spare = holder[spareKey];
  if (fits(spare)) { holder[spareKey] = cur || null; holder[field] = spare; return spare; }
  if (spare) drop(spare);
  holder[spareKey] = cur || null;
  sizePairStats.made++;
  return (holder[field] = make());
}

/** Both sets let go (a pass's release): the current and the spare. */
export function dropPair(holder, field, drop) {
  for (const k of [field, `${field}Spare`]) { if (holder[k]) drop(holder[k]); holder[k] = null; }
}
