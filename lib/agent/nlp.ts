/**
 * Multilingual text helpers: Devanagari ⇄ Roman transliteration, phonetic keys,
 * fuzzy matching, Hindi/English number and amount parsing, unit synonyms.
 * Pure functions, no I/O.
 */

/* ----------------------------------------------------------- normalisation */

const DEVANAGARI_DIGITS = '०१२३४५६७८९';

export function normaliseText(input: string): string {
  return input
    .normalize('NFC')
    .replace(/[०-९]/g, (d) => String(DEVANAGARI_DIGITS.indexOf(d)))
    .replace(/[₹]/g, ' rupees ')
    .replace(/(\d),(\d{2,3})/g, '$1$2') // 5,000 -> 5000 ; 1,00,000 -> 100000 (applied twice below)
    .replace(/(\d),(\d{2,3})/g, '$1$2')
    .toLowerCase()
    .replace(/[.,!?।;:"'()\[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(input: string): string[] {
  return normaliseText(input).split(' ').filter(Boolean);
}

export function hasDevanagari(s: string): boolean {
  return /[ऀ-ॿ]/.test(s);
}

/* ---------------------------------------------------------- transliteration */

const CONSONANTS: Record<string, string> = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n', ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
  त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n', प: 'p', फ: 'f', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', व: 'v', श: 'sh',
  ष: 'sh', स: 's', ह: 'h', ळ: 'l', क़: 'q', ख़: 'kh', ग़: 'g', ज़: 'j', ड़: 'r', ढ़: 'rh', फ़: 'f', य़: 'y',
};
const VOWELS: Record<string, string> = { अ: 'a', आ: 'a', इ: 'i', ई: 'i', उ: 'u', ऊ: 'u', ए: 'e', ऐ: 'e', ओ: 'o', औ: 'o', ऑ: 'o', ऋ: 'ri' };
const MATRAS: Record<string, string> = { 'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'े': 'e', 'ै': 'e', 'ो': 'o', 'ौ': 'o', 'ॉ': 'o', 'ृ': 'ri' };

/** Rough Devanagari → Roman. Good enough to compare words by sound, not for display. */
export function transliterate(input: string): string {
  const s = input.normalize('NFC');
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (CONSONANTS[ch]) {
      out += CONSONANTS[ch];
      const next = s[i + 1];
      if (next === '़') i++;
      const n2 = s[i + 1];
      if (n2 && (MATRAS[n2] || n2 === '्')) continue; // a matra or virama replaces the inherent 'a'
      out += 'a';
    } else if (MATRAS[ch]) out += MATRAS[ch];
    else if (VOWELS[ch]) out += VOWELS[ch];
    else if (ch === 'ं' || ch === 'ँ') out += 'n';
    else if (ch === 'ः') out += 'h';
    else if (ch === '्' || ch === '़') continue;
    else out += ch;
  }
  return out;
}

/** Sound-alike key: Roman or Devanagari spellings of the same word collapse to the same key. */
export function phoneticKey(word: string): string {
  let w = hasDevanagari(word) ? transliterate(word) : word;
  w = w.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return '';
  w = w
    .replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/q/g, 'k').replace(/x/g, 'ks')
    .replace(/w/g, 'v').replace(/z/g, 'j').replace(/chh/g, 'c').replace(/ch/g, 'c')
    .replace(/sh/g, 's').replace(/(k|g|b|d|t|j)h/g, '$1')
    .replace(/y/g, 'i').replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/aa/g, 'a')
    .replace(/(.)\1+/g, '$1');
  const first = w[0];
  const rest = w.slice(1).replace(/[aeiou]/g, '');
  return (/[aeiou]/.test(first) ? first : first) + rest.replace(/(.)\1+/g, '$1');
}

/** Roman form used for fuzzy comparison of any token. */
export function romanise(word: string): string {
  return (hasDevanagari(word) ? transliterate(word) : word).toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** Score 0–1 for how well a spoken token matches an alias. */
export function wordSimilarity(spoken: string, alias: string): number {
  const a = normaliseText(spoken);
  const b = normaliseText(alias);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ra = romanise(a);
  const rb = romanise(b);
  if (ra && ra === rb) return 0.97;
  const long = Math.max(ra.length, rb.length);
  if (long >= 5 && levenshtein(ra, rb) <= 1) return 0.88;
  if (long >= 7 && levenshtein(ra, rb) <= 2) return 0.8;
  const pa = phoneticKey(a);
  const pb = phoneticKey(b);
  if (pa.length >= 3 && pa === pb && Math.min(ra.length, rb.length) >= 4) return 0.84;
  return 0;
}

/* ------------------------------------------------------------------ numbers */

const NUM_WORDS: Record<string, number> = {
  // English
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30,
  forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
  // Hindi (Roman)
  ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, panch: 5, paanch: 5, chhe: 6, chhah: 6, cheh: 6, chhey: 6, saat: 7, sat: 7, aath: 8, ath: 8,
  nau: 9, no: 9, das: 10, dus: 10, gyarah: 11, barah: 12, baarah: 12, terah: 13, chaudah: 14, pandrah: 15, solah: 16, satrah: 17, atharah: 18,
  unnis: 19, bees: 20, ikkis: 21, baees: 22, teis: 23, chaubis: 24, pachchis: 25, pachis: 25, pachees: 25, chhabbis: 26, sattais: 27, atthais: 28,
  untis: 29, tees: 30, tis: 30, paintis: 35, chalis: 40, paintalis: 45, pachas: 50, pachaas: 50, saath: 60, sattar: 70, assi: 80, nabbe: 90, sau: 100,
  // Hindi (Devanagari)
  एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, पाँच: 5, छह: 6, छः: 6, छे: 6, सात: 7, आठ: 8, नौ: 9, दस: 10, ग्यारह: 11, बारह: 12, तेरह: 13, चौदह: 14,
  पंद्रह: 15, पन्द्रह: 15, सोलह: 16, सत्रह: 17, अठारह: 18, उन्नीस: 19, बीस: 20, इक्कीस: 21, बाईस: 22, तेईस: 23, चौबीस: 24, पच्चीस: 25, छब्बीस: 26,
  सत्ताईस: 27, अट्ठाईस: 28, उनतीस: 29, तीस: 30, पैंतीस: 35, चालीस: 40, पैंतालीस: 45, पचास: 50, साठ: 60, सत्तर: 70, अस्सी: 80, नब्बे: 90, सौ: 100,
};
const MULTIPLIERS: Record<string, number> = {
  hazaar: 1000, hazar: 1000, hajar: 1000, thousand: 1000, हज़ार: 1000, हजार: 1000, k: 1000,
  lakh: 100000, lac: 100000, lakhs: 100000, लाख: 100000,
};

export function isNumberToken(t: string): boolean {
  return /^\d+(\.\d+)?$/.test(t) || t in NUM_WORDS;
}

export function numberFromToken(t: string): number | null {
  if (/^\d+$/.test(t)) return Number(t);
  if (/^\d+k$/.test(t)) return Number(t.slice(0, -1)) * 1000;
  if (t in NUM_WORDS) return NUM_WORDS[t];
  return null;
}

export interface NumberSpan {
  value: number;
  start: number;
  end: number; // exclusive token index
}

/** Finds numbers in a token list, joining "twenty five", "paanch hazaar", "2 lakh". */
/** "do" (two / give) and "ek" (one) double as everyday words; "bhej do", "kar do" are verbs. */
const AMBIGUOUS_NUMBER = new Set(['do', 'ek', 'दो', 'एक', 'no', 'sat', 'tin', 'ath']);
const VERBISH = new Set(['bhej', 'bhejo', 'kar', 'karo', 'laga', 'lagao', 'de', 'dena', 'hata', 'hatao', 'add', 'rakh', 'rakho', 'bata', 'batao', 'dikha', 'dikhao', 'jod', 'jodo', 'dal', 'daal', 'bana', 'banao', 'likh', 'likho', 'kijiye', 'dijiye', 'bol', 'bolo', 'sun', 'suna', 'chhod', 'ruk', 'हटा', 'कर', 'लगा', 'भेज', 'दे', 'बता', 'दिखा', 'जोड़', 'डाल', 'बना', 'लिख', 'रख']);

function ambiguousIsNumber(tokens: string[], i: number): boolean {
  if (!AMBIGUOUS_NUMBER.has(tokens[i])) return true;
  if (/^[a-z]{2,3}$/.test(tokens[i]) && !['do', 'ek'].includes(tokens[i])) {
    // "no", "sat", "tin", "ath": only a number right before a unit word.
    return Boolean(tokens[i + 1] && canonicalUnit(tokens[i + 1]));
  }
  if (i === tokens.length - 1) return false;
  if (i > 0 && VERBISH.has(tokens[i - 1])) return false;
  return true;
}

export function findNumbers(tokens: string[]): NumberSpan[] {
  const spans: NumberSpan[] = [];
  for (let i = 0; i < tokens.length; i++) {
    let v = numberFromToken(tokens[i]);
    if (v === null) continue;
    if (!ambiguousIsNumber(tokens, i)) continue;
    let end = i + 1;
    // English tens + units: "twenty five"
    if (v >= 20 && v % 10 === 0 && v < 100 && tokens[end] && numberFromToken(tokens[end]) !== null && numberFromToken(tokens[end])! < 10 && /^[a-z]+$/.test(tokens[i]) && !(tokens[i] in { bees: 1, tees: 1, tis: 1 })) {
      v += numberFromToken(tokens[end])!;
      end++;
    }
    // multipliers
    while (tokens[end] && tokens[end] in MULTIPLIERS && tokens[end] !== 'k') {
      v *= MULTIPLIERS[tokens[end]];
      end++;
      const more = tokens[end] && numberFromToken(tokens[end]);
      if (more && more < 1000 && tokens[end + 1] && tokens[end + 1] in MULTIPLIERS && MULTIPLIERS[tokens[end + 1]] < v) {
        v += more * MULTIPLIERS[tokens[end + 1]];
        end += 2;
      }
    }
    spans.push({ value: v, start: i, end });
    i = end - 1;
  }
  return spans;
}

/** Parses an amount such as "5,000", "paanch hazaar", "2 lakh". Returns whole rupees. */
export function parseAmount(text: string): number | null {
  const tokens = tokenize(text);
  const spans = findNumbers(tokens);
  if (!spans.length) return null;
  const withCue = spans.filter((s) => /rupa|rupe|rupee|rs|₹|रुपय|रुपए|रुपये/.test(tokens.slice(s.end, s.end + 2).join(' ') + ' ' + tokens.slice(Math.max(0, s.start - 1), s.start).join(' ')));
  const pick = (withCue.length ? withCue : spans).sort((a, b) => b.value - a.value)[0];
  return pick.value;
}

/* -------------------------------------------------------------------- units */

/** Canonical unit → spoken synonyms (Roman + Devanagari). */
export const UNIT_SYNONYMS: Record<string, string[]> = {
  carton: ['carton', 'cartons', 'cartoon', 'cartoons', 'karton', 'peti', 'petti', 'petiyan', 'कार्टन', 'कार्तन', 'कारटन', 'कार्टून', 'पेटी', 'पेटियाँ', 'पेटियां', 'कार्टून', 'cartan', 'curtains', 'curtain'],
  bag: ['bag', 'bags', 'bori', 'boriyan', 'bora', 'thaila', 'थैला', 'बोरी', 'बैग', 'बोरा'],
  tin: ['tin', 'tins', 'dabba', 'dabbe', 'टिन', 'डिब्बा', 'डब्बा', 'डिब्बे'],
  case: ['case', 'cases', 'केस'],
  packet: ['packet', 'packets', 'pkt', 'pack', 'पैकेट'],
  box: ['box', 'boxes', 'dibba', 'बॉक्स', 'डिब्बी'],
  kg: ['kg', 'kilo', 'kilos', 'किलो'],
};

export function canonicalUnit(token: string): string | null {
  const t = token.toLowerCase();
  for (const [unit, words] of Object.entries(UNIT_SYNONYMS)) {
    if (words.includes(t)) return unit;
  }
  return null;
}

export function isUnitToken(token: string): boolean {
  return canonicalUnit(token) !== null;
}

/* ------------------------------------------------------------- yes / no etc */

const YES = [
  'yes', 'yeah', 'yep', 'ok', 'okay', 'confirm', 'confirmed', 'sure', 'correct', 'right', 'proceed', 'go ahead', 'do it', 'place it', 'submit',
  'haan', 'han', 'haa', 'ha', 'ji', 'jee', 'ji haan', 'theek', 'thik', 'theek hai', 'thik hai', 'sahi', 'sahi hai', 'kar do', 'kardo', 'kar dijiye', 'kijiye',
  'laga do', 'bhej do', 'pakka', 'bilkul', 'done', 'हाँ', 'हां', 'जी', 'ठीक', 'ठीक है', 'सही', 'सही है', 'कर दो', 'कर दीजिए', 'कन्फर्म', 'बिल्कुल', 'पक्का', 'लगा दो', 'भेज दो',
];
const NO = [
  'no', 'nope', 'cancel', 'stop', 'dont', "don't", 'do not', 'abort', 'wait', 'hold on', 'nahi', 'nahin', 'nahi nahi', 'na', 'mat', 'ruko', 'rukiye', 'ruk jao', 'rehne do', 'rahne do', 'cancel kar do', 'radd', 'band',
  'नहीं', 'ना', 'मत', 'रुको', 'रुकिए', 'रहने दो', 'कैंसिल', 'रद्द', 'बंद',
];

export type Answer = 'yes' | 'no' | null;

/** Deterministic yes/no — confirmations never depend on a language model. */
export function classifyAnswer(text: string): Answer {
  const n = normaliseText(text);
  if (!n) return null;
  const tokens = n.split(' ');
  if (tokens.length > 6) return null; // a long sentence is a new instruction, not an answer
  const joined = ` ${n} `;
  const hit = (list: string[]) => list.some((w) => (w.includes(' ') ? joined.includes(` ${w} `) : tokens.includes(w)));
  const no = hit(NO);
  const yes = hit(YES);
  if (no && !yes) return 'no';
  if (no && yes) return /nahi|nahin|नहीं|no|cancel|mat|मत/.test(n) ? 'no' : 'yes';
  if (yes) return 'yes';
  return null;
}

/** Words that mean "start over / new task". */
export function isResetPhrase(text: string): boolean {
  return /(^| )(new order|naya order|start over|start again|reset|from scratch|shuru se|naye sire se|naya shuru|नया ऑर्डर|नया order|फिर से शुरू|शुरू से)( |$)/.test(normaliseText(text));
}

/** Script/language style detection for replies: en | hi (Devanagari) | hl (Hinglish Roman). */
export type ReplyLang = 'en' | 'hi' | 'hl';

const HINGLISH_CUES = /\b(karo|kar|dena|bhej|bhejo|laga|batao|bata|dikhao|kitna|kitne|kya|hai|hain|ka|ki|ke|ko|mein|aur|aaj|nahi|haan|chahiye|wala|wali|jaisa|pichhle|pichle|udhaar|udhar|baaki|baki|peti|bori|rupaye|rupay|diye|mujhe|mera|meri|mere|maal|paanch|das|bees|karna|karni|kijiye|dijiye)\b/;

export function detectReplyLang(text: string, stickTo?: ReplyLang): ReplyLang {
  const devanagariChars = (text.match(/[ऀ-ॿ]/g) ?? []).length;
  const latinChars = (text.match(/[a-zA-Z]/g) ?? []).length;
  if (devanagariChars > 0 && devanagariChars >= latinChars * 0.4) return 'hi';
  if (HINGLISH_CUES.test(normaliseText(text))) return 'hl';
  if (devanagariChars > 0) return 'hi';
  return latinChars > 0 ? (stickTo && stickTo !== 'en' && text.split(/\s+/).length <= 2 ? stickTo : 'en') : (stickTo ?? 'en');
}
