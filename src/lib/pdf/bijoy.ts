/**
 * Lightweight Bijoy (ANSI / SutonnyMJ) detection & conversion to Unicode Bangla.
 * Many legacy Bangladeshi PDFs embed SutonnyMJ/Bijoy ANSI glyphs instead of Unicode,
 * causing extracted text to appear as garbled Latin/extended characters.
 */

const BIJOY_FONT_PATTERN = /sutonny|bijoy|sulekha|tonny|nikoshban|kalpurushansi|boishakhi/i

/** Detect if a PDF font name indicates a legacy Bijoy ANSI encoding. */
export function isBijoyFont(fontName: string): boolean {
  return BIJOY_FONT_PATTERN.test(fontName)
}

/** Heuristic check if an extracted text block looks like Bijoy ANSI gibberish. */
export function looksLikeBijoyText(text: string): boolean {
  if (!text || text.length < 6) return false
  // Already has Unicode Bangla characters
  if (/[\u0980-\u09FF]/.test(text)) return false
  // Bijoy heavily uses symbols like ‡, †, Ô, Õ, Av, ev, Kv, mv, bv, ©, ¨, ¦
  const markers = (text.match(/[‡†ÔÕ©¨¦¯°±²³´µ¶·¸¹º»¼½¾¿ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓ]/g) ?? []).length
  return markers >= 2 && markers / text.length > 0.04
}

const BIJOY_MAP: [string, string][] = [
  // Multi-char sequences first
  ['Av', 'আ'],
  ['A', 'অ'],
  ['B', 'ই'],
  ['C', 'ঈ'],
  ['D', 'উ'],
  ['E', 'ঊ'],
  ['F', 'ঋ'],
  ['G', 'এ'],
  ['H', 'ঐ'],
  ['I', 'ও'],
  ['J', 'ঔ'],
  ['K', 'ক'],
  ['L', 'খ'],
  ['M', 'গ'],
  ['N', 'ঘ'],
  ['O', 'ঙ'],
  ['P', 'চ'],
  ['Q', 'ছ'],
  ['R', 'জ'],
  ['S', 'ঝ'],
  ['T', 'ঞ'],
  ['U', 'ট'],
  ['V', 'ঠ'],
  ['W', 'ড'],
  ['X', 'ঢ'],
  ['Y', 'ণ'],
  ['Z', 'ত'],
  ['_', 'থ'],
  ['`', 'দ'],
  ['a', 'ধ'],
  ['b', 'ন'],
  ['c', 'প'],
  ['d', 'ফ'],
  ['e', 'ব'],
  ['f', 'ভ'],
  ['g', 'ম'],
  ['h', 'য'],
  ['i', 'র'],
  ['j', 'ল'],
  ['k', 'শ'],
  ['l', 'ষ'],
  ['m', 'স'],
  ['n', 'হ'],
  ['o', 'ড়'],
  ['p', 'ঢ়'],
  ['q', 'য়'],
  ['r', 'ৎ'],
  ['s', 'ং'],
  ['t', 'ঃ'],
  ['u', 'ঁ'],
  // Kar / Matra
  ['v', 'া'],
  ['w', 'ি'],
  ['x', 'ী'],
  ['y', 'ু'],
  ['z', 'ূ'],
  ['~', 'ূ'],
  ['„', 'ৃ'],
  ['‡', 'ে'],
  ['†', 'ে'],
  ['‰', 'ৈ'],
  ['Š', 'ৈ'],
  ['Ö', '্র'],
  ['ª', '্র'],
  ['«', '্র'],
  ['¨', '্য'],
  ['©', 'র্'],
  ['&', '্'],
  ['|', '।'],
  // Common conjuncts
  ['ÿ', 'ক্ষ'],
  ['Á', 'জ্ঞ'],
  ['Î', 'ত্র'],
  ['Ï', 'দ্দ'],
  ['Ð', 'দ্ধ'],
  ['Ñ', 'দ্ব'],
  ['Ò', 'দ্ম'],
  ['Ó', 'ন্ত'],
  ['Ô', 'ন্দ'],
  ['Õ', 'ন্ধ'],
  ['×', 'প্র'],
  ['Ø', 'ব্জ'],
  ['Ù', 'ব্দ'],
  ['Ú', 'ব্ধ'],
  ['Û', 'ভ্র'],
  ['Ü', 'ম্ন'],
  ['Ý', 'ম্প'],
  ['Þ', 'ম্ফ'],
  ['ß', 'ম্ব'],
  ['à', 'ম্ভ'],
  ['á', 'ম্ম'],
  ['â', 'ম্ল'],
  ['ã', 'ল্ক'],
  ['ä', 'ল্গ'],
  ['å', 'ল্ট'],
  ['æ', 'ল্ড'],
  ['ç', 'ল্প'],
  ['è', 'ল্ম'],
  ['é', 'ল্ল'],
  ['ê', 'শ্চ'],
  ['ë', 'শ্ন'],
  ['ì', 'শ্ম'],
  ['í', 'শ্ল'],
  ['î', 'ষ্ক'],
  ['ï', 'ষ্ট'],
  ['ð', 'ষ্ঠ'],
  ['ñ', 'ষ্ণ'],
  ['ò', 'ষ্প'],
  ['ó', 'ষ্ম'],
  ['ô', 'স্ক'],
  ['õ', 'স্ত'],
  ['ö', 'স্থ'],
  ['÷', 'স্ন'],
  ['ø', 'স্প'],
  ['ù', 'স্ম'],
  ['ú', 'স্ল'],
  ['û', 'হ্ণ'],
  ['ü', 'হ্ম'],
  ['ý', 'হ্ল'],
  // Digits
  ['0', '০'],
  ['1', '১'],
  ['2', '২'],
  ['3', '৩'],
  ['4', '৪'],
  ['5', '৫'],
  ['6', '৬'],
  ['7', '৭'],
  ['8', '৮'],
  ['9', '৯'],
]

/**
 * Convert Bijoy ANSI encoded Bangla string to Unicode Bangla,
 * reordering pre-base matras (ি, ে, ৈ) and reph (র্) to logical Unicode order.
 */
export function bijoyToUnicode(input: string): string {
  let out = input
  for (const [src, dst] of BIJOY_MAP) {
    if (out.includes(src)) {
      out = out.split(src).join(dst)
    }
  }
  // Reorder pre-base matras (ি, ে, ৈ) placed before consonant(s) in visual Bijoy order
  out = out.replace(/([িেৈ])((?:[ক-হড়-য়]্)*[ক-হড়-য়])/g, '$2$1')
  // Combine ে + া → ো, and ে + ৗ → ৌ
  out = out.replace(/ো/g, 'ো').replace(/ৌ/g, 'ৌ')
  // Move reph (র্) that visually follows consonant back before consonant
  out = out.replace(/((?:[ক-হড়-য়]্)*[ক-হড়-য়][া-ৌ]?)র্/g, 'র্$1')
  return out
}
