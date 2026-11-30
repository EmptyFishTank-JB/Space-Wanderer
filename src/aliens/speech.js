// How the peoples talk: each dialect a way of turning plain speech into its
// own, so one line said by an Oru of the Hollows, a Kethri of a hive and a
// Mhuun of the Freeholds comes out three ways. The turns are fixed by the
// speaker and the line, never random, so the same person says the same thing
// the same way every time. Pure: no DOM.
import { hash } from '../render/gfx.js';

const sub = (s, pairs) => pairs.reduce((a, [re, to]) => a.replace(re, to), s);
const cap = (s) => s.replace(/(^|[.!?]\s+|\.\.\.\s*)([a-z])/g, (m, p, c) => p + c.toUpperCase());
const pick = (arr, h, k) => arr[Math.floor(hash(h, k) * arr.length) % arr.length];
// "I" and its kin, to another person or number
const firstPerson = (s, I, am, me, my) => sub(s, [[/\bI am\b/g, `${I} ${am}`], [/\bI'm\b/g, `${I} ${am}`], [/\bI was\b/g, `${I} ${am === 'is' ? 'was' : 'were'}`], [/\bI have\b/g, `${I} ${am === 'is' ? 'has' : 'have'}`], [/\bI do not\b/g, `${I} ${am === 'is' ? 'does' : 'do'} not`], [/\bI\b/g, I], [/\b[Mm]e\b/g, me], [/\bmine\b/g, `${my === 'our' ? 'ours' : my}`], [/\b[Mm]y\b/g, my]]);

/** The dialects: each { name, species, say(line, h) }. h: the speaker's and the line's own number. */
export const DIALECTS = {
  hollow: {
    name: 'Hollow-speech', species: 'oru', text: 'The old speech of the Clans: slow, formal, and never "I", only "this one".',
    say: (s, h) => cap(sub(firstPerson(s, 'this one', 'is', 'this one', 'this one\'s'), [[/\b[Yy]ou are\b/g, 'that one is'], [/\b[Yy]ou have\b/g, 'that one has'], [/\b[Yy]our\b/g, 'that one\'s'], [/\b[Yy]ou\b/g, 'that one']])).replace(/\.$/, '...'),
  },
  compact: {
    name: 'Compact cant', species: 'oru', text: 'Miners\' cant: short, no articles, a grunt to finish.',
    say: (s, h) => cap(sub(s, [[/\b(the|a|an) /gi, ''], [/\bI am\b/g, 'Am'], [/\bI'm\b/g, 'Am'], [/\bvery /g, '']])) + (hash(h, 1) > 0.5 ? ` ${pick(['Good.', 'Yes.', 'Hm.'], h, 2)}` : ''),
  },
  highlane: {
    name: 'High Lane', species: 'selleth', text: 'The road-song speech of the Choir: long vowels, hissing sibilants, a blessing at the end.',
    say: (s, h) => { let t = s.replace(/\b(\w+?)s\b/g, (m, w, i) => (hash(h, i) > 0.55 ? `${w}ss` : m)); t = t.replace(/\byou\b/, 'you, friend-of-the-road,').replace(/, ([.!?])/g, '$1'); return cap(t) + (hash(h, 3) > 0.4 ? ` ${pick(['Walk well.', 'May your lane be long.', 'Sing it onward.'], h, 4)}` : ''); },
  },
  market: {
    name: 'Market Selleth', species: 'selleth', text: 'The quick talk of the merchant houses: everything a bargain, everyone a friend.',
    say: (s, h) => `${hash(h, 1) > 0.45 ? 'Yes-yes! ' : ''}${cap(s.replace(/\byou\b/, 'you, my friend,').replace(/, ([.!?])/g, '$1'))}${hash(h, 2) > 0.5 ? ` ${pick(['Good price, for you.', 'A bargain, truly.', 'Tell your friends.'], h, 3)}` : ''}`,
  },
  hive: {
    name: 'Hive-tongue', species: 'kethri', text: 'The speech of a hive: never "I", always "we", with the clicks it thinks in.',
    say: (s, h) => { const t = cap(sub(firstPerson(s, 'we', 'are', 'us', 'our'), [[/\bWe are\b/g, 'We are'], [/\bwe is\b/g, 'we are']])); const parts = t.split(/(?<=[.!?])\s+/); return parts.map((p, i) => (i === 0 && parts.length > 1 ? `${p} K'tk.` : p)).join(' ') + (parts.length === 1 ? ` ${pick(["K'tk.", 'Tk-tk.', "K'rr."], h, 1)}` : ''); },
  },
  lattice: {
    name: 'Lattice trade-speech', species: 'kethri', text: 'The Guild\'s working speech: every sentence labeled, every agreement acknowledged.',
    say: (s, h) => `${pick(['Statement:', 'Observation:', 'Note:'], h, 1)} ${cap(s.replace(/\bI think\b/g, 'Assessment:'))}${hash(h, 2) > 0.55 ? ' Acknowledged.' : ''}`,
  },
  hold: {
    name: 'Holdspeech', species: 'mhuun', text: 'Freeholder talk: loud, blunt, a rumble before and a word or two shouted.',
    say: (s, h) => {
      const words = s.split(' '), long = words.reduce((b, w, i) => (w.replace(/\W/g, '').length > (words[b] || '').replace(/\W/g, '').length ? i : b), 0);
      words[long] = words[long].toUpperCase();
      let body = words.join(' ');
      if (hash(h, 2) > 0.6) body = `Small one, ${/^I\b/.test(body) || body === body.toUpperCase() ? body : body[0].toLowerCase() + body.slice(1)}`;
      return `${pick(['Hrm.', 'HA.', 'Hrrm.'], h, 1)} ${body}`;
    },
  },
  company: {
    name: 'Company talk', species: 'mhuun', text: 'Mercenary talk: everything is coin, everything is a contract.',
    say: (s, h) => `${pick(['Aye.', 'Right.', 'Listen.'], h, 1)} ${cap(sub(s, [[/\bcredits\b/g, 'coin'], [/\bmoney\b/g, 'coin'], [/\bwork\b/g, 'a contract'], [/\bjob\b/g, 'contract']]))}${hash(h, 2) > 0.55 ? ' That\'s the contract.' : ''}`,
  },
  drift: {
    name: 'Drift-murmur', species: 'ithiri', text: 'The murmur of the Drift: soft, all lowercase, trailing off, and a voice heard as a color.',
    say: (s, h) => `(${pick(['a soft blue feeling', 'a slow green feeling', 'a pale gold feeling', 'a rose-colored hush'], h, 1)}) ${sub(firstPerson(s, 'we', 'are', 'us', 'our').toLowerCase(), [[/\bwe is\b/g, 'we are'], [/\.(\s|$)/g, '...$1']])}`.trim(),
  },
  assembly: {
    name: 'Assembly formal', species: 'ithiri', text: 'The Assembly\'s diplomatic register: every contraction undone, a courtesy before and after.',
    say: (s, h) => `${pick(['With respect:', 'It is pleasing to say:', 'If it may be said:'], h, 1)} ${cap(sub(s, [[/\bI'm\b/g, 'I am'], [/\bdon't\b/g, 'do not'], [/\bcan't\b/g, 'cannot'], [/\bit's\b/g, 'it is'], [/\bwon't\b/g, 'will not']]))}${hash(h, 2) > 0.5 ? ' It has been an honor.' : ''}`,
  },
};

/** A line in a speaker's own dialect. h: the speaker's number; k: which line it is. */
export const say = (dialect, line, h, k = 0) => (DIALECTS[dialect] ? DIALECTS[dialect].say(line, (h ^ Math.imul(k + 1, 2654435761)) >>> 0) : line);

// what people say about their work, in plain speech (each speaker turns it into their own)
export const ROLE_LINES = {
  trader: ['I am buying cheap and selling dear, like everyone.', 'If you have spare room in your hold, I may have work for you.'],
  miner: ['There is good ore in the rings of this system, if you know where to look.', 'I have dug in worse rock than this station.'],
  engineer: ['I can fix nearly anything that has a seam.', 'Your ship sounded rough coming in. I could hear it from the gate.'],
  elder: ['I have seen this station built, and I expect I will see it taken apart.', 'The young ones want to go everywhere at once. I never did.'],
  pilgrim: ['I am going where the road goes. It is a good way to travel.', 'I have one more station to see, and then another.'],
  navigator: ['I have plotted jumps through stars you have not named yet.', 'The lanes here are crowded. I prefer them empty.'],
  envoy: ['I speak for my people here, when anyone listens.', 'I have come to talk terms with the station\'s owners.'],
  courier: ['I carry what cannot be sent by signal. Do not ask what.', 'I have three deliveries and two days. It is plenty.'],
  broker: ['Everything has a price. I find out what it is.', 'I can put you in touch with anyone. For a fee.'],
  mercenary: ['I am looking for a contract. Something with a fight in it.', 'The pirates out past the station are getting bold. Good for business.'],
  herder: ['I brought a herd to the market down on the planet. Now I want a drink.', 'A station is a herd too. You just have to know who leads it.'],
  hauler: ['I can carry what you cannot.', 'Give me a heavy load and a long run and I am happy.'],
  scholar: ['I am writing down everything I see here. You are in it now.', 'Your kind are very interesting. I mean that kindly.'],
  wanderer: ['I came because the current came here. I will go when it goes.', 'There is nowhere I need to be. It is a fine feeling.'],
  crew: ['I am looking for a berth on a ship that is going somewhere.', 'Sign me on and you will not regret it. Probably.'],
};
