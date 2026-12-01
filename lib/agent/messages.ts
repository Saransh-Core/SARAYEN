import type { ReplyLang } from './nlp';

/**
 * Replies are composed from verified results with fixed templates — never free text from
 * the model — so a success message can only exist after the operation really succeeded.
 */
export interface Msg {
  en: string;
  hl: string; // Hinglish (Roman Hindi)
  hi: string; // Hindi (Devanagari)
}

export const m = (en: string, hl: string, hi: string): Msg => ({ en, hl, hi });
/** Same text in all languages (names, numbers). */
export const same = (s: string): Msg => ({ en: s, hl: s, hi: s });

export function join(parts: Msg[], sep = ' '): Msg {
  return { en: parts.map((p) => p.en).join(sep), hl: parts.map((p) => p.hl).join(sep), hi: parts.map((p) => p.hi).join(sep) };
}

export function display(msg: Msg, lang: ReplyLang): string {
  return msg[lang];
}

/** What is spoken: English as-is; Hindi and Hinglish speak the Devanagari variant. */
export function speech(msg: Msg, lang: ReplyLang): string {
  return lang === 'en' ? msg.en : hindiSpeech(msg.hi);
}

/* ------------------------------------------------------------ Hindi numbers */

const BELOW_100 = [
  'शून्य', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ', 'दस', 'ग्यारह', 'बारह', 'तेरह', 'चौदह', 'पंद्रह', 'सोलह', 'सत्रह', 'अठारह', 'उन्नीस',
  'बीस', 'इक्कीस', 'बाईस', 'तेईस', 'चौबीस', 'पच्चीस', 'छब्बीस', 'सत्ताईस', 'अट्ठाईस', 'उनतीस', 'तीस', 'इकतीस', 'बत्तीस', 'तैंतीस', 'चौंतीस', 'पैंतीस',
  'छत्तीस', 'सैंतीस', 'अड़तीस', 'उनतालीस', 'चालीस', 'इकतालीस', 'बयालीस', 'तैंतालीस', 'चौवालीस', 'पैंतालीस', 'छियालीस', 'सैंतालीस', 'अड़तालीस', 'उनचास',
  'पचास', 'इक्यावन', 'बावन', 'तिरपन', 'चौवन', 'पचपन', 'छप्पन', 'सत्तावन', 'अट्ठावन', 'उनसठ', 'साठ', 'इकसठ', 'बासठ', 'तिरसठ', 'चौंसठ', 'पैंसठ',
  'छियासठ', 'सड़सठ', 'अड़सठ', 'उनहत्तर', 'सत्तर', 'इकहत्तर', 'बहत्तर', 'तिहत्तर', 'चौहत्तर', 'पचहत्तर', 'छिहत्तर', 'सतहत्तर', 'अठहत्तर', 'उनासी',
  'अस्सी', 'इक्यासी', 'बयासी', 'तिरासी', 'चौरासी', 'पचासी', 'छियासी', 'सत्तासी', 'अट्ठासी', 'नवासी', 'नब्बे', 'इक्यानवे', 'बानवे', 'तिरानवे',
  'चौरानवे', 'पचानवे', 'छियानवे', 'सत्तानवे', 'अट्ठानवे', 'निन्यानवे',
];

/** 12480 → "बारह हज़ार चार सौ अस्सी". Falls back to digits above one crore. */
export function hindiNumber(n: number): string {
  if (!Number.isInteger(n) || n < 0) return String(n);
  if (n < 100) return BELOW_100[n];
  if (n >= 10_000_000) return String(n);
  const parts: string[] = [];
  const lakh = Math.floor(n / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const hundred = Math.floor((n % 1000) / 100);
  const rest = n % 100;
  if (lakh) parts.push(`${BELOW_100[lakh]} लाख`);
  if (thousand) parts.push(`${BELOW_100[thousand]} हज़ार`);
  if (hundred) parts.push(`${BELOW_100[hundred]} सौ`);
  if (rest) parts.push(BELOW_100[rest]);
  return parts.join(' ');
}

const SPOKEN_TERMS: [RegExp, string][] = [
  [/\bUPI\b/g, 'यूपीआई'], [/\bCash\b/gi, 'कैश'], [/\bCheque\b/gi, 'चेक'], [/\bBank transfer\b/gi, 'बैंक ट्रांसफर'],
  [/\bfree\b/gi, 'फ्री'], [/\bscheme\b/gi, 'स्कीम'], [/\bmissing\b/gi, 'मिसिंग'], [/\bdamaged\b/gi, 'डैमेज्ड'], [/\brefused\b/gi, 'रिफ्यूज्ड'],
  [/\bconfirm\b/gi, 'कन्फर्म'], [/\bcarton\b/gi, 'कार्टन'], [/\bdraft\b/gi, 'ड्राफ्ट'], [/\border\b/gi, 'ऑर्डर'], [/\bstock\b/gi, 'स्टॉक'],
];

/** Turns "₹12,480", "ORD-2484" and bare digits in a Devanagari sentence into spoken Hindi words. */
export function hindiSpeech(text: string): string {
  let out = text
    .replace(/ORD-(\d+)/g, (_, d: string) => `ऑर्डर नंबर ${hindiNumber(Number(d))}`)
    .replace(/INV-(\d+)/g, (_, d: string) => `इनवॉइस नंबर ${hindiNumber(Number(d))}`)
    .replace(/PAY-(\d+)/g, (_, d: string) => `पेमेंट नंबर ${hindiNumber(Number(d))}`)
    .replace(/₹\s?([\d,]+)/g, (_, d: string) => `${hindiNumber(Number(d.replace(/,/g, '')))} रुपये`)
    .replace(/(\d{4})-(\d{2})-(\d{2})/g, (_, y: string, mo: string, d: string) => `${hindiNumber(Number(d))} तारीख ${hindiNumber(Number(mo))} महीना ${hindiNumber(Number(y))}`)
    .replace(/\d[\d,]*/g, (d) => hindiNumber(Number(d.replace(/,/g, ''))));
  for (const [re, hi] of SPOKEN_TERMS) out = out.replace(re, hi);
  return out;
}
