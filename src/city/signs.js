// The city's signs: the words on its shops and towers, in the mixed scripts a real port city has (Japan's streets are the model:
// signs in several languages side by side), and in the other peoples' own scripts where they live in the city. Every name here is
// made up. Text is drawn in a 5 x 7 pixel font into one small atlas (a slot a sign, a mask the card colors by the sign's neon), so a
// sign at 320 x 180 is a few readable pixels. A sign in another people's script keeps its plain-English reading beside it (`translated`):
// the card shows that one in place of the script when the player has the translator (the Parley, aliens/tongue.js: understands()).
// Pure: no DOM; the atlas is a typed array.
import { strHash, hash } from '../render/gfx.js';

export const GLYPH_W = 5, GLYPH_H = 7, SLOT_W = 96, SLOT_H = 10, ATLAS_W = 1024, PER_ROW = Math.floor(ATLAS_W / SLOT_W);

// 5 x 7 glyphs: seven rows of five bits, each row one base-32 digit (the left pixel the high bit).
const L = {
  A: 'ehhvhhh', B: 'uhhuhhu', C: 'ehggghe', D: 'uhhhhhu', E: 'vgguggv', F: 'vgguggg', G: 'ehgnhhf', H: 'hhhvhhh', I: 'e44444e', J: '72222ic', K: 'hikokih', L: 'ggggggv', M: 'hrllhhh',
  N: 'hpljhhh', O: 'ehhhhhe', P: 'uhhuggg', Q: 'ehhhlid', R: 'uhhukih', S: 'fgge11u', T: 'v444444', U: 'hhhhhhe', V: 'hhhhha4', W: 'hhhllrh', X: 'hha4ahh', Y: 'hha4444', Z: 'v1248gv',
  0: 'ehjlphe', 1: '4c4444e', 2: 'eh1248v', 3: 'u11e11u', 4: '26aiv22', 5: 'vgu11he', 6: '68guhhe', 7: 'v124888', 8: 'ehhehhe', 9: 'ehhf12c',
  '&': 'cik8lid', '-': '000v000', '.': '0000004', ' ': '0000000',
};
const CYR = { Б: 'vgguhhu', Г: 'vgggggg', Д: '6aaaavh', Ж: 'lle4ell', З: 'u11e11u', И: 'hjllphh', Й: 'hjllphh', Л: '799999h', П: 'vhhhhhh', Ф: '4elle44', Ц: 'iiiiiv1', Ч: 'hhhf111', Ш: 'llllllv', Э: 'u11f11u', Ю: 'illtlli', Я: 'fhhf59h' };
const CYR_LATIN = { А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', У: 'Y', Х: 'X' };
const GRK = { Γ: 'vgggggg', Δ: '44aahhv', Θ: 'ehhvhhe', Λ: '44aahhh', Ξ: 'v00e00v', Π: 'vhhhhhh', Σ: 'vg848gv', Φ: '4elle44', Ψ: 'llle444', Ω: 'ehhhaar' };
const GRK_LATIN = { Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X' };
const KANA = { ア: 'v24ck44', イ: '34ck444', ウ: '4vh1248', オ: '4v4cl44', カ: '4v5599i', キ: '4v4v444', コ: 'v11111v', サ: 'ava2248', シ: 'g91248g', ス: 'v24aah1', タ: 'u22eiic', ト: 'ggmoggg', ナ: '44v448g', ニ: 'e00000v', ノ: '124488g', ハ: 'aa99hhh', マ: 'v124ah0', ミ: 'e0e0e00', ム: '44caihf', メ: '1ic4ahg', ラ: 'e0v1248', リ: 'iiii22c', ル: '9999ddi', レ: 'ggggiko', ロ: 'vhhhhhv', ン: 'g81248g', ー: '000v000' };
const HAN = { 大: '44v4ahh', 中: '4vllv44', 小: '44ll4ah', 山: '4lllllv', 水: '4le4el4', 月: 'vhvhvhj', 日: 'vhhvhhv', 口: '0vhhhv0', 田: 'vllvllv', 木: '44v4el4', 人: '444aahh', 火: '4ll4ahh' };

const rowsOf = (s) => [...s].map((c) => parseInt(c, 32));
const GLYPHS = new Map();
for (const [k, v] of Object.entries({ ...L, ...CYR, ...GRK, ...KANA, ...HAN })) GLYPHS.set(String(k), rowsOf(v));
for (const [k, v] of Object.entries({ ...CYR_LATIN, ...GRK_LATIN })) GLYPHS.set(k, GLYPHS.get(v));

/** The other peoples' scripts: a glyph for each letter, made from the letter and the people's style, the same every time. Five columns, seven rows. */
export const ALIEN_STYLE = { oru: 'blocks', selleth: 'sweeps', kethri: 'zigzag', mhuun: 'dots', krathul: 'spikes', ithiri: 'bars' };
function alienRows(tongue, ch) {
  const h = strHash(`${tongue}:${ch}`), r = (i) => hash(h, i), style = ALIEN_STYLE[tongue] || 'blocks', rows = [];
  for (let y = 0; y < GLYPH_H; y++) {
    let b = 0;
    if (style === 'blocks') b = [0b11111, 0b10001, 0b11011, 0b01110, 0b00100, 0b11111, 0b10101][Math.floor(r(y) * 7)] & (r(9) > 0.5 ? 0b11111 : 0b01110 | (y % 2 ? 0 : 0b10001));
    else if (style === 'sweeps') { const x = Math.round(2 + 2 * Math.sin(r(8) * 6.28 + y * (0.5 + r(9) * 0.9))); b = (1 << (4 - Math.max(0, Math.min(4, x)))) | (r(y) > 0.7 ? 1 << (4 - Math.max(0, Math.min(4, x + 1))) : 0); }
    else if (style === 'zigzag') { const x = Math.abs(((y * (1 + Math.floor(r(8) * 2)) + Math.floor(r(9) * 8)) % 8) - 4); b = 1 << (4 - Math.min(4, x)); if (y === 0 || y === 6) b |= r(y + 20) > 0.5 ? 0b11111 : 0; }
    else if (style === 'dots') b = (r(y) > 0.5 ? 0b10101 : 0b01010) & (r(y + 30) > 0.3 ? 0b11111 : 0b00100);
    else if (style === 'spikes') b = y < 3 ? (1 << (4 - Math.min(4, y + Math.floor(r(8) * 2)))) | (1 << Math.min(4, y + Math.floor(r(9) * 2))) : (r(y) > 0.5 ? 0b00100 : 0b01110);
    else b = (r(8) > 0.5 ? 0b00100 : 0b01010) | (y % 3 === Math.floor(r(9) * 3) ? 0b10001 : 0);
    rows.push(b & 31);
  }
  return rows;
}
/** The rows of a glyph for a script ('latin' or any: the font above; an alien tongue's: made), or the blank. */
export function glyphOf(script, ch, tongue = null) {
  if (tongue) return alienRows(tongue, ch);
  return GLYPHS.get(ch) || GLYPHS.get(ch.toUpperCase()) || GLYPHS.get(' ');
}

// ───────── the words ─────────
const W1 = ['LANTERN', 'HALCYON', 'BRINE', 'QUILL', 'MERROW', 'TIDE', 'EMBER', 'SALT', 'COBALT', 'JUNIPER', 'MARLOW', 'AMBER', 'WREN', 'NOVA', 'ORCHID', 'VESPA', 'LOOM', 'FERRY', 'MIRROR', 'HARBOR'];
const W2 = ['NOODLE', 'PHARMACY', 'CYCLES', 'BAR', 'ARCADE', 'BOOKS', 'TAILOR', 'DOCK', 'LOUNGE', 'CLINIC', 'MARKET', 'STUDIO', 'HOTEL', 'TEA', 'GRILL', 'LIGHTS', 'REPAIR', 'BANK', 'SALON', 'DINER'];
const KANA_SET = Object.keys(KANA).filter((k) => k !== 'ー' && k !== 'ン'), HAN_WORDS = ['大中', '水月', '山口', '日木', '田中', '火山', '大水', '小田', '人口', '月山', '中山', '木日'];
const CYR_WORDS = ['БАР', 'ПОРТ', 'ДОМ', 'ЧАЙ', 'ЗАРЯ', 'ЦЕНТР', 'ЛАПША', 'ЖАР', 'АПТЕКА', 'КАФЕ', 'МАГАЗИН', 'ЮГ', 'ПЕКАРНЯ'];
const GRK_WORDS = ['ΜΑΡΙΝΑ', 'ΦΑΡΟΣ', 'ΑΓΟΡΑ', 'ΛΙΜΑΝΙ', 'ΠΛΑΖΑ', 'ΩΚΕΑΝΟΣ', 'ΘΑΛΑΣΣΑ', 'ΞΕΝΟΣ', 'ΣΟΦΙΑ', 'ΨΑΡΙ'];
const ALIEN_MEANINGS = ['TEMPLE OF TIDES', 'STONE HALL', 'LANE SONG', 'HIVE MARKET', 'BELL HOUSE', 'WARM BED', 'FRESH FISH', 'TRADE POST', 'REPAIRS', 'HEALER', 'DEEP CELLAR', 'LONG TABLE', 'MAPS', 'PILOTS GUILD', 'LOST AND FOUND', 'CLEAN WATER'];
const pickOf = (r, a) => a[Math.floor(r() * a.length) % a.length];

/** The scripts a city's signs are in, by weight (the other peoples' only where the city has them, more in the harbor and market districts). */
export const SCRIPT_WEIGHTS = { latin: 40, kana: 17, han: 9, cyrillic: 8, greek: 6 };
/**
 * One sign's words: { text, script ('latin' | 'kana' | 'han' | 'cyrillic' | 'greek' | 'alien'), tongue (an alien script's people, or null), translated (the plain reading of an alien sign, else null), big (a billboard, not a shop's fascia) }.
 * r: a random source () => [0, 1); where: { city: { peoples }, district, tall }.
 */
export function signFor(r, where = {}) {
  const peoples = (where.city && where.city.peoples) || [];
  const aliens = peoples.length ? 14 + (where.district === 1 || where.district === 0 ? 4 : 0) : 0, tot = Object.values(SCRIPT_WEIGHTS).reduce((a, b) => a + b, 0) + aliens;
  let u = r() * tot, script = 'alien'; // (what is left after the human scripts' weights: the other peoples')
  for (const [k, w] of Object.entries(SCRIPT_WEIGHTS)) { if (u < w) { script = k; break; } u -= w; }
  if (script === 'alien' && !aliens) script = 'latin';
  const big = !!where.tall && r() < 0.55;
  if (script === 'kana') { const n = 2 + Math.floor(r() * 3); return { text: Array.from({ length: n }, () => pickOf(r, KANA_SET)).join('') + (r() < 0.3 ? 'ン' : r() < 0.3 ? 'ー' : ''), script, tongue: null, translated: null, big }; }
  if (script === 'han') return { text: pickOf(r, HAN_WORDS), script, tongue: null, translated: null, big };
  if (script === 'cyrillic') return { text: pickOf(r, CYR_WORDS), script, tongue: null, translated: null, big };
  if (script === 'greek') return { text: pickOf(r, GRK_WORDS), script, tongue: null, translated: null, big };
  if (script === 'alien') { const tongue = pickOf(r, peoples), meaning = pickOf(r, ALIEN_MEANINGS); return { text: meaning, script, tongue, translated: meaning, big }; }
  const a = pickOf(r, W1), b = r() < 0.55 ? ` ${pickOf(r, W2)}` : r() < 0.2 ? ` ${Math.floor(r() * 90) + 10}` : '';
  return { text: (a + b).slice(0, 16), script: 'latin', tongue: null, translated: null, big };
}

// ───────── the atlas ─────────
/** The pixels a line of text takes across (a glyph and a column between). */
export const textPx = (text) => text.length * (GLYPH_W + 1) - 1;
/**
 * The sign texts baked into one atlas: a slot of SLOT_W x SLOT_H a text, ATLAS_W wide, the text centered in it as a mask in the red channel (the card colors it).
 * texts: [{ text, script, tongue }]. Returns { w, h, data (Uint8Array RGBA), slots }.
 */
export function bakeSignAtlas(texts) {
  const rows = Math.max(1, Math.ceil(texts.length / PER_ROW)), w = ATLAS_W, h = rows * SLOT_H, data = new Uint8Array(w * h * 4);
  texts.forEach((t, i) => {
    const sx = (i % PER_ROW) * SLOT_W, sy = Math.floor(i / PER_ROW) * SLOT_H, chars = [...t.text].slice(0, 15), x0 = sx + Math.floor((SLOT_W - textPx(chars.join(''))) / 2), y0 = sy + 1;
    chars.forEach((ch, k) => {
      const g = glyphOf(t.script, ch, t.tongue);
      for (let y = 0; y < GLYPH_H; y++) for (let x = 0; x < GLYPH_W; x++) if (g[y] & (16 >> x)) { const o = ((y0 + y) * w + x0 + k * (GLYPH_W + 1) + x) * 4; data[o] = 255; data[o + 3] = 255; }
    });
  });
  return { w, h, data, slots: texts.length };
}
/** The slot's rectangle in the atlas, in texels. */
export const slotRect = (i) => [(i % PER_ROW) * SLOT_W, Math.floor(i / PER_ROW) * SLOT_H, SLOT_W, SLOT_H];
