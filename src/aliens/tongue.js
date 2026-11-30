// The other peoples' own languages, as a human hears them: without a
// translator, what an Oru, a Selleth, a Kethri, a Mhuun or an Ithiri says
// comes out in their tongue. Each tongue has its own sounds, and each word of
// a line always comes out the same (the same word, the same sound, in every
// line, so a listener can start to pick a few out), with names left as they
// are. A human's speech needs no translating. With the Parley, the earpiece
// the outfitters sell, every tongue comes through in plain speech. Pure: no DOM.
import { strHash, hash } from '../render/gfx.js';

/** Each people's tongue: its name, its syllables, how its words end, and how it's written down (a separator, a mark). */
export const TONGUES = {
  oru: { name: 'Oru stone-speech', syl: ['bru', 'gor', 'hum', 'dak', 'ok', 'um', 'ar', 'dru', 'mog', 'ul', 'ba', 'thok', 'gra', 'on'], ends: ['', '', 'k', 'm', 'rr'], sep: '', text: 'Deep and slow, every word a rumble from the chest.' },
  selleth: { name: 'Selleth lane-song', syl: ['sae', 'ith', 'el', 'ssa', 'vae', 'ri', 'lis', 'thae', 'ne', 'yss', 'ora', 'esh', 'li', 'va'], ends: ['', 'ss', 'th', 'e'], sep: '', text: 'Sung more than spoken: long vowels and a hiss on the end.' },
  kethri: { name: 'Kethri clicktongue', syl: ["k't", 'tch', 'ri', 'ikk', 'zz', "t'k", 'ka', 'ess', "q'", 'irr', 'tik', 'xa'], ends: ['', 'k', "'", 'tt'], sep: '-', text: 'Clicks and hisses, in strings: most of it is in the mandibles.' },
  mhuun: { name: 'Mhuun hold-talk', syl: ['mhu', 'un', 'hrom', 'bal', 'gru', 'oon', 'dum', 'ha', 'vor', 'ust', 'bra', 'hoo', 'grom'], ends: ['', 'h', 'n', 'mm'], sep: '', text: 'Loud, rolling and full of laughter, even when it isn\'t funny.' },
  krathul: { name: 'Kra\'thul war-tongue', syl: ['kra', 'thul', 'gash', 'drok', 'zar', 'uk', 'rakh', 'thar', 'gul', 'vrok', 'ash', 'tak', 'grr', 'oth'], ends: ['', 'k', 'sh', 'rr'], sep: '\'', text: 'Guttural and clipped, every word bitten off at the end.' },
  ithiri: { name: 'Ithiri bell-speech', syl: ['i', 'thi', 'li', 'ae', 'ui', 'wen', 'eli', 'sie', 'ry', 'ii', 'lu', 'oa'], ends: ['', '~', 'n'], sep: '', text: 'Chimes, as much as words: their bells ring with every one.' },
};

/** The translator: personal kit, worn in the ear, sold at a station's outfitter. */
export const PARLEY = { id: 'parley', name: 'Parley earpiece', price: 4800, text: 'A translator worn in the ear. It knows the other peoples\' tongues, trade-speech and dialects both, and speaks them into your ear as plain speech.' };

/** Whether you understand someone: a human always; the others with the Parley. */
export const understands = (profile, species) => !species || species === 'human' || !TONGUES[species] || !!(profile && profile.translator);

const cap1 = (w) => w[0].toUpperCase() + w.slice(1);
/** One word in a tongue: from the word itself, so it's the same every time. */
function wordIn(T, w) {
  const h = strHash(`${T.name}:${w.toLowerCase()}`);
  const n = Math.max(1, Math.min(4, Math.round(w.length / 3)));
  const parts = Array.from({ length: n }, (_, i) => T.syl[Math.floor(hash(h, i) * T.syl.length) % T.syl.length]);
  return (parts.join(T.sep) + T.ends[Math.floor(hash(h, 9) * T.ends.length) % T.ends.length]).replace(/''+/g, "'").replace(/'-/g, '-');
}
/**
 * A line as it sounds in the speaker's tongue: each word turned into one of theirs, names
 * (capitalized in the middle of a sentence), numbers and the punctuation kept.
 */
export function foreign(species, line) {
  const T = TONGUES[species];
  if (!T) return line;
  const toks = line.match(/[A-Za-z][A-Za-z'-]*|[^A-Za-z]+/g) || [];
  const isWord = (t) => !!t && /^[A-Za-z]/.test(t);
  const capd = (t) => isWord(t) && /^[A-Z]/.test(t) && !/^I($|')/.test(t); // (not "I", "I'm")
  let start = true;
  return toks.map((tok, i) => {
    if (!isWord(tok)) { if (/[.!?]/.test(tok)) start = true; return tok; }
    // a name: capitalized in the middle of a sentence, or at its start with another capitalized word after (Brandt Station)
    const next = toks[i + 1] === ' ' ? toks[i + 2] : null, prev = toks[i - 1] === ' ' ? toks[i - 2] : null;
    const name = capd(tok) && (!start || capd(next) || (capd(prev) && !start));
    const out = name ? tok : wordIn(T, tok), first = start;
    start = false;
    return first && !name ? cap1(out) : out;
  }).join('');
}
/**
 * What you hear from someone: { text, heard } — their words as they are, if you understand
 * them, else in their tongue (heard false), with the tongue's name.
 */
export function heard(profile, species, line) {
  if (understands(profile, species)) return { text: line, heard: true, tongue: null };
  return { text: foreign(species, line), heard: false, tongue: TONGUES[species].name };
}
/** Buy the Parley (profile p): what happened, to show. */
export function buyParley(p) {
  if (p.translator) return 'You have a Parley already: it goes wherever you go';
  if (p.credits < PARLEY.price) return 'Not enough credits';
  p.credits -= PARLEY.price;
  p.translator = true;
  return `Bought: the ${PARLEY.name}. The other peoples' speech comes through in plain words now`;
}
