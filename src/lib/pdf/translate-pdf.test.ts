import { describe, it, expect } from 'vitest'
import { bijoyToUnicode, isBijoyFont, looksLikeBijoyText } from './bijoy'
import {
  analyzeTextScripts,
  isAlreadyInTargetScript,
  shouldSkipTranslation,
  splitMixedScriptRuns,
} from './translate-engine'

describe('PDF Translator utilities', () => {
  it('detects legacy Bijoy font names', () => {
    expect(isBijoyFont('SutonnyMJ')).toBe(true)
    expect(isBijoyFont('BCDFEE+SutonnyOMJ-Bold')).toBe(true)
    expect(isBijoyFont('NotoSansBengali-Regular')).toBe(false)
  })

  it('converts Bijoy ANSI strings into proper Unicode Bangla', () => {
    const converted = bijoyToUnicode('evsjv‡`k')
    expect(converted).toBe('বাংলাদেশ')
    expect(looksLikeBijoyText('বাংলাদেশ')).toBe(false)
  })

  it('skips pure numbers, URLs, emails, and punctuation during translation', () => {
    expect(shouldSkipTranslation('12345.67')).toBe(true)
    expect(shouldSkipTranslation('$1,250.00')).toBe(true)
    expect(shouldSkipTranslation('https://paperflow.sohagsheik.com')).toBe(true)
    expect(shouldSkipTranslation('hello@example.com')).toBe(true)
    expect(shouldSkipTranslation('Quarterly Financial Report')).toBe(false)
    expect(shouldSkipTranslation('বাংলাদেশের অর্থনীতি')).toBe(false)
  })

  it('detects mixed Bangla + English text and splits runs for pure single-language output', () => {
    const mixed = 'Admission Notice ভর্তি বিজ্ঞপ্তি 2026'
    const analysis = analyzeTextScripts(mixed)
    expect(analysis.isMixed).toBe(true)
    expect(analysis.scripts).toContain('en')
    expect(analysis.scripts).toContain('bn')

    // Pure target text is detected so it stays untouched
    expect(isAlreadyInTargetScript('বাংলাদেশের অর্থনীতি', 'bn')).toBe(true)
    expect(isAlreadyInTargetScript('Quarterly Financial Report', 'bn')).toBe(false)
    expect(isAlreadyInTargetScript('Quarterly Financial Report', 'en')).toBe(true)

    // Mixed text splits into English (to translate) + Bangla (keep untouched when tgt=bn)
    const runsForBn = splitMixedScriptRuns(mixed, 'bn')
    expect(runsForBn).toHaveLength(2)
    expect(runsForBn[0]).toEqual({ text: 'Admission Notice', lang: 'en', isTarget: false })
    expect(runsForBn[1]).toEqual({ text: 'ভর্তি বিজ্ঞপ্তি 2026', lang: 'bn', isTarget: true })

    // When target is English, English run stays untouched and Bangla run is marked for translation
    const runsForEn = splitMixedScriptRuns(mixed, 'en')
    expect(runsForEn[0].isTarget).toBe(true)
    expect(runsForEn[1].isTarget).toBe(false)
  })
})
