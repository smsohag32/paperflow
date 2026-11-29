import { aiClient, type AiProgressEvent } from '@/lib/ai/engine'

export type TranslationEngineKind = 'browser' | 'ollama' | 'local-nllb' | 'local-ai' | 'libre'

export interface TranslateLanguage {
  code: string
  name: string
  nativeName: string
  ocrCode: string
  rtl?: boolean
  complexScript?: boolean
}

export const PDF_TRANSLATE_LANGUAGES: TranslateLanguage[] = [
  { code: 'en', name: 'English', nativeName: 'English', ocrCode: 'eng' },
  { code: 'bn', name: 'Bangla', nativeName: 'বাংলা', ocrCode: 'ben', complexScript: true },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', ocrCode: 'hin', complexScript: true },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', ocrCode: 'ara', rtl: true, complexScript: true },
  { code: 'es', name: 'Spanish', nativeName: 'Español', ocrCode: 'spa' },
  { code: 'fr', name: 'French', nativeName: 'Français', ocrCode: 'fra' },
  { code: 'de', name: 'German', nativeName: 'Deutsch', ocrCode: 'deu' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português', ocrCode: 'por' },
  { code: 'zh', name: 'Chinese', nativeName: '中文', ocrCode: 'chi_sim' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語', ocrCode: 'jpn' },
]

export const LOCAL_TRANSLATION_MODEL_ID = 'Xenova/m2m100_418M'
export const LOCAL_NLLB_MODEL_ID = 'Xenova/nllb-200-distilled-600M'

/* ────────────── Local Ollama Probe (Free 95-98% Context-Aware AI) ────────────── */

export interface OllamaProbeResult {
  ok: boolean
  models: string[]
  error?: string
}

export async function probeOllamaServer(baseUrl = 'http://localhost:11434'): Promise<OllamaProbeResult> {
  const clean = baseUrl.replace(/\/+$/, '')
  try {
    const res = await fetch(`${clean}/api/tags`, { method: 'GET' })
    if (!res.ok) return { ok: false, models: [], error: `HTTP ${res.status}` }
    const data = (await res.json()) as { models?: { name: string }[] }
    const models = (data.models ?? []).map((m) => m.name).filter(Boolean)
    return { ok: true, models }
  } catch (err) {
    return {
      ok: false,
      models: [],
      error: err instanceof Error ? err.message : 'Ollama not reachable at ' + clean,
    }
  }
}

/* ────────────── Browser Native Translator API (Chrome/Edge On-Device AI) ────────────── */

interface NativeTranslatorInstance {
  translate(text: string): Promise<string>
  destroy?: () => void
}

interface NativeTranslatorAPI {
  availability(opts: { sourceLanguage: string; targetLanguage: string }): Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>
  create(opts: {
    sourceLanguage: string
    targetLanguage: string
    monitor?: (m: EventTarget) => void
  }): Promise<NativeTranslatorInstance>
}

function getNativeTranslatorAPI(): NativeTranslatorAPI | null {
  const g = globalThis as unknown as {
    Translator?: NativeTranslatorAPI
  }
  if (g.Translator && typeof g.Translator.create === 'function') {
    return g.Translator
  }
  return null
}

export interface BrowserTranslatorSupport {
  supported: boolean
  status: 'available' | 'downloadable' | 'downloading' | 'unavailable'
  reason?: string
}

/** Resolve the primary probe source language when source is 'auto'. */
export function resolvePrimarySourceLang(srcLang: string, tgtLang: string): string {
  if (srcLang !== 'auto') return srcLang
  return tgtLang === 'en' ? 'bn' : 'en'
}

export async function checkBrowserTranslatorSupport(
  srcLang: string,
  tgtLang: string,
): Promise<BrowserTranslatorSupport> {
  const api = getNativeTranslatorAPI()
  if (!api) {
    return {
      supported: false,
      status: 'unavailable',
      reason: 'Chrome/Edge 138+ on-device Translator API not detected in this browser.',
    }
  }
  const effectiveSrc = resolvePrimarySourceLang(srcLang, tgtLang)
  if (effectiveSrc === tgtLang) {
    return { supported: false, status: 'unavailable', reason: 'Source and target languages are the same.' }
  }
  try {
    const status = await api.availability({ sourceLanguage: effectiveSrc, targetLanguage: tgtLang })
    return {
      supported: status !== 'unavailable',
      status,
      reason:
        status === 'unavailable'
          ? `This browser does not have an on-device language pack for ${effectiveSrc} → ${tgtLang} yet.`
          : undefined,
    }
  } catch (err) {
    return {
      supported: false,
      status: 'unavailable',
      reason: err instanceof Error ? err.message : 'Unable to query browser Translator API.',
    }
  }
}

/* ────────────── Per-Block & Mixed-Script Language Detection ────────────── */

const LATIN_LANGS = new Set(['en', 'es', 'fr', 'de', 'pt'])

function classifyWordScript(word: string): string | null {
  if (/[\u0980-\u09FF]/.test(word)) return 'bn'
  if (/[\u0900-\u097F]/.test(word)) return 'hi'
  if (/[\u0600-\u06FF]/.test(word)) return 'ar'
  if (/[\u3040-\u30FF]/.test(word)) return 'ja'
  if (/[\u4E00-\u9FFF]/.test(word)) return 'zh'
  if (/[A-Za-zÀ-ÿ]/.test(word)) return 'en'
  return null
}

export interface ScriptAnalysis {
  scripts: string[]
  dominant: string | null
  isMixed: boolean
}

/** Detect which scripts (bn, en/latin, hi, ar, zh, ja) appear in a text block. */
export function analyzeTextScripts(text: string): ScriptAnalysis {
  const counts: Record<string, number> = {}
  const add = (lang: string, n: number) => {
    if (n > 0) counts[lang] = (counts[lang] ?? 0) + n
  }
  add('bn', (text.match(/[\u0980-\u09FF]/g) ?? []).length)
  add('hi', (text.match(/[\u0900-\u097F]/g) ?? []).length)
  add('ar', (text.match(/[\u0600-\u06FF]/g) ?? []).length)
  add('ja', (text.match(/[\u3040-\u30FF]/g) ?? []).length)
  add('zh', (text.match(/[\u4E00-\u9FFF]/g) ?? []).length)
  add('en', (text.match(/[A-Za-z]/g) ?? []).length)

  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1])
  // Ignore tiny 1-char noise when another script dominates heavily
  const significant = entries.filter(([, count]) => count >= 2 || entries.length === 1)
  const scripts = significant.map(([lang]) => lang)
  return {
    scripts,
    dominant: scripts[0] ?? null,
    isMixed: scripts.length > 1,
  }
}

/** Returns true if a text block is ALREADY written exclusively in the target script. */
export function isAlreadyInTargetScript(text: string, tgtLang: string): boolean {
  const { scripts } = analyzeTextScripts(text)
  if (scripts.length !== 1) return false
  const only = scripts[0]
  if (only === tgtLang) return true
  // For non-English Latin targets (es/fr/de/pt), we can't distinguish from English by script alone
  // so only skip when target is explicitly a non-Latin script OR when target is 'en' and script is 'en'
  return false
}

export interface ScriptRun {
  text: string
  lang: string
  isTarget: boolean
}

/**
 * Split a mixed-language sentence/paragraph (e.g. "আপনার Email address লিখুন")
 * into script-homogeneous runs so already-target runs stay untouched while
 * foreign runs get translated into tgtLang.
 */
export function splitMixedScriptRuns(text: string, tgtLang: string): ScriptRun[] {
  const tokens = text.split(/(\s+)/)
  const runs: ScriptRun[] = []
  let curText = ''
  let curLang: string | null = null

  const pushCurrent = () => {
    if (!curText.trim()) {
      curText = ''
      curLang = null
      return
    }
    const lang = curLang ?? tgtLang
    const isTarget = lang === tgtLang || (LATIN_LANGS.has(tgtLang) && lang === 'en' && tgtLang === 'en')
    runs.push({ text: curText.trim(), lang, isTarget })
    curText = ''
    curLang = null
  }

  for (const tok of tokens) {
    if (!tok) continue
    if (/^\s+$/.test(tok)) {
      if (curText) curText += ' '
      continue
    }
    const script = classifyWordScript(tok)
    if (!script) {
      // Numbers/punctuation stick with the current run
      curText += tok
      continue
    }
    if (curLang === null) {
      curLang = script
      curText += tok
    } else if (curLang === script) {
      curText += tok
    } else {
      pushCurrent()
      curLang = script
      curText = tok
    }
  }
  pushCurrent()
  return runs
}

/* ────────────── Translation Deduplication & Smart Skip ────────────── */

/** Returns true for numbers, dates, URLs, emails, or pure symbols that shouldn't be translated. */
export function shouldSkipTranslation(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed || trimmed.length <= 1) return true
  if (/^[\d\s.,:%$€£¥৳+-/()[\]#@*•–—=_|]+$/.test(trimmed)) return true
  if (/^(https?:\/\/|www\.)\S+$/i.test(trimmed)) return true
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return true
  return false
}

/** Split very long paragraphs at sentence boundaries so neural MT models stay fast & accurate. */
function splitIntoChunks(text: string, maxChars = 420): string[] {
  if (text.length <= maxChars) return [text]
  const sentences = text.split(/(?<=[.!?।])\s+/)
  const chunks: string[] = []
  let cur = ''
  for (const s of sentences) {
    if (!cur) {
      cur = s
    } else if (cur.length + 1 + s.length <= maxChars) {
      cur += ' ' + s
    } else {
      chunks.push(cur)
      cur = s
    }
  }
  if (cur) chunks.push(cur)
  return chunks.flatMap((c) => {
    if (c.length <= maxChars) return [c]
    const parts: string[] = []
    for (let i = 0; i < c.length; i += maxChars) {
      parts.push(c.slice(i, i + maxChars))
    }
    return parts
  })
}

/* ────────────── Unified Translation Session (Supports Mixed-Language Auto-Detect) ────────────── */

export interface TranslationSessionOptions {
  engine: TranslationEngineKind
  /** Pass 'auto' to auto-detect each block/segment (ideal for mixed Bangla + English PDFs). */
  srcLang: string
  tgtLang: string
  ollamaUrl?: string
  ollamaModel?: string
  libreUrl?: string
  libreApiKey?: string
  onModelProgress?: (info: { stage: string; progress: number }) => void
}

export class PdfTranslationSession {
  private engine: TranslationEngineKind
  private srcLang: string
  private tgtLang: string
  private ollamaUrl: string
  private ollamaModel: string
  private libreUrl: string
  private libreApiKey: string
  private nativeTranslators = new Map<string, NativeTranslatorInstance>()
  private cache = new Map<string, string>()
  public cacheHits = 0
  public translatedCount = 0
  public skippedAlreadyTarget = 0

  constructor(opts: TranslationSessionOptions) {
    this.engine = opts.engine
    this.srcLang = opts.srcLang
    this.tgtLang = opts.tgtLang
    this.ollamaUrl = (opts.ollamaUrl || 'http://localhost:11434').replace(/\/+$/, '')
    this.ollamaModel = (opts.ollamaModel || 'gemma3:4b').trim()
    this.libreUrl = (opts.libreUrl || 'http://localhost:5000/translate').trim()
    this.libreApiKey = (opts.libreApiKey || '').trim()
  }

  private async getOrCreateNativeTranslator(
    src: string,
    onProgress?: (info: { stage: string; progress: number }) => void,
  ): Promise<NativeTranslatorInstance> {
    const key = `${src}->${this.tgtLang}`
    const existing = this.nativeTranslators.get(key)
    if (existing) return existing

    const api = getNativeTranslatorAPI()
    if (!api) {
      throw new Error('Browser Native Translator API is not available. Switch to Local ONNX AI or Self-Hosted LibreTranslate.')
    }
    const instance = await api.create({
      sourceLanguage: src,
      targetLanguage: this.tgtLang,
      monitor: (m) => {
        m.addEventListener('downloadprogress', (e: Event) => {
          const ev = e as unknown as { loaded?: number; total?: number }
          const pct = ev.total && ev.total > 0 ? ev.loaded! / ev.total : ev.loaded ?? 0
          onProgress?.({
            stage: `Downloading browser language pack (${src.toUpperCase()} → ${this.tgtLang.toUpperCase()})…`,
            progress: Math.min(1, Math.max(0, pct)),
          })
        })
      },
    })
    this.nativeTranslators.set(key, instance)
    return instance
  }

  /** Warm up / download the chosen translation engine before translating pages. */
  async prepare(onProgress?: (info: { stage: string; progress: number }) => void): Promise<void> {
    if (this.engine === 'browser') {
      const primarySrc = resolvePrimarySourceLang(this.srcLang, this.tgtLang)
      onProgress?.({ stage: 'Preparing on-device browser language pack…', progress: 0.05 })
      await this.getOrCreateNativeTranslator(primarySrc, onProgress)
      onProgress?.({ stage: 'Browser Translator ready', progress: 1 })
      return
    }

    if (this.engine === 'local-ai' || this.engine === 'local-nllb') {
      const modelId = this.engine === 'local-nllb' ? LOCAL_NLLB_MODEL_ID : LOCAL_TRANSLATION_MODEL_ID
      const label = this.engine === 'local-nllb' ? 'NLLB-200 600M (High-Accuracy)' : 'M2M100 418M'
      onProgress?.({ stage: `Loading local ${label} model (cached in browser)…`, progress: 0.05 })
      await aiClient.loadModel(modelId, (ev: AiProgressEvent) => {
        onProgress?.({
          stage: ev.file ? `Loading ${ev.file}` : ev.status || 'Downloading model…',
          progress: ev.progress ?? 0.5,
        })
      })
      onProgress?.({ stage: `Local ${label} model ready`, progress: 1 })
      return
    }

    if (this.engine === 'ollama') {
      onProgress?.({ stage: `Checking local Ollama (${this.ollamaModel})…`, progress: 0.2 })
      const probe = await probeOllamaServer(this.ollamaUrl)
      if (!probe.ok) {
        throw new Error(
          `Cannot connect to Ollama at ${this.ollamaUrl}. Make sure Ollama is running with OLLAMA_ORIGINS="*" enabled.`,
        )
      }
      onProgress?.({ stage: `Connected to Ollama (${this.ollamaModel})`, progress: 1 })
      return
    }

    if (this.engine === 'libre') {
      if (!this.libreUrl) throw new Error('Enter a LibreTranslate endpoint URL.')
      onProgress?.({ stage: 'Connected to LibreTranslate endpoint', progress: 1 })
    }
  }

  /**
   * Translate a single text block cleanly into `tgtLang`.
   * - Automatically preserves blocks that are ALREADY purely in `tgtLang` (e.g. Bangla stays Bangla when Target = Bangla).
   * - When `srcLang === 'auto'` or mixed scripts are detected (e.g. Bangla + English in the same paragraph),
   *   splits by script run and translates ONLY the non-target segments so the result becomes 100% pure target language!
   */
  async translateText(rawText: string, signal?: AbortSignal): Promise<string> {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    const cleaned = rawText.replace(/\s+/g, ' ').trim()
    if (shouldSkipTranslation(cleaned)) return rawText

    // 1. If block is already exclusively in target script (e.g. pure Bangla when Target = Bangla), keep untouched!
    if (isAlreadyInTargetScript(cleaned, this.tgtLang)) {
      this.skippedAlreadyTarget++
      return rawText
    }

    const analysis = analyzeTextScripts(cleaned)

    // 2. Mixed-script block (e.g. "Admission Notice — ভর্তি বিজ্ঞপ্তি 2026"): translate only foreign runs!
    if (analysis.isMixed && (this.srcLang === 'auto' || analysis.scripts.includes(this.tgtLang))) {
      const runs = splitMixedScriptRuns(cleaned, this.tgtLang)
      const outParts: string[] = []
      for (const run of runs) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
        if (run.isTarget || shouldSkipTranslation(run.text)) {
          outParts.push(run.text)
        } else {
          const translatedRun = await this.translatePureBlock(run.text, run.lang, signal)
          outParts.push(translatedRun)
        }
      }
      return outParts.join(' ').replace(/\s+/g, ' ').trim() || rawText
    }

    // 3. Single-script block: resolve source language automatically if 'auto'
    const effectiveSrc =
      this.srcLang === 'auto'
        ? analysis.dominant && analysis.dominant !== this.tgtLang
          ? analysis.dominant
          : resolvePrimarySourceLang('auto', this.tgtLang)
        : this.srcLang

    if (effectiveSrc === this.tgtLang) {
      this.skippedAlreadyTarget++
      return rawText
    }

    return this.translatePureBlock(cleaned, effectiveSrc, signal)
  }

  private async translatePureBlock(cleaned: string, src: string, signal?: AbortSignal): Promise<string> {
    const cacheKey = `${src}|${this.tgtLang}|${cleaned}`
    const cached = this.cache.get(cacheKey)
    if (cached !== undefined) {
      this.cacheHits++
      return cached
    }

    const chunks = splitIntoChunks(cleaned, this.engine === 'browser' ? 900 : 380)
    const translatedChunks: string[] = []

    for (const chunk of chunks) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
      const out = await this.translateChunk(chunk, src, signal)
      translatedChunks.push(out.trim())
    }

    const result = translatedChunks.join(' ').replace(/\s+/g, ' ').trim() || cleaned
    this.cache.set(cacheKey, result)
    this.translatedCount++
    return result
  }

  private async translateChunk(chunk: string, src: string, signal?: AbortSignal): Promise<string> {
    if (this.engine === 'browser') {
      const translator = await this.getOrCreateNativeTranslator(src)
      return translator.translate(chunk)
    }

    if (this.engine === 'local-ai' || this.engine === 'local-nllb') {
      const modelId = this.engine === 'local-nllb' ? LOCAL_NLLB_MODEL_ID : LOCAL_TRANSLATION_MODEL_ID
      return aiClient.translate(modelId, chunk, src, this.tgtLang)
    }

    if (this.engine === 'ollama') {
      const tgtMeta = PDF_TRANSLATE_LANGUAGES.find((l) => l.code === this.tgtLang)
      const tgtName = tgtMeta ? `${tgtMeta.name} (${tgtMeta.nativeName})` : this.tgtLang
      const res = await fetch(`${this.ollamaUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.ollamaModel,
          stream: false,
          options: { temperature: 0.1 },
          messages: [
            {
              role: 'system',
              content: `You are a professional document translator. Translate the user's text accurately and naturally into ${tgtName}. Preserve numbers, proper nouns, and meaning faithfully. Output ONLY the translated text with no explanations, quotes, or notes.`,
            },
            { role: 'user', content: chunk },
          ],
        }),
        signal,
      })
      if (!res.ok) {
        const msg = await res.text().catch(() => res.statusText)
        throw new Error(`Ollama error (${res.status}): ${msg.slice(0, 140)}`)
      }
      const data = (await res.json()) as { message?: { content?: string } }
      return (data.message?.content ?? chunk).trim()
    }

    // Open-source LibreTranslate (self-hosted / local instance)
    const body: Record<string, string> = {
      q: chunk,
      source: src,
      target: this.tgtLang,
      format: 'text',
    }
    if (this.libreApiKey) body.api_key = this.libreApiKey

    const res = await fetch(this.libreUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    })
    if (!res.ok) {
      const msg = await res.text().catch(() => res.statusText)
      throw new Error(`LibreTranslate error (${res.status}): ${msg.slice(0, 140)}`)
    }
    const json = (await res.json()) as { translatedText?: string }
    return json.translatedText ?? chunk
  }

  dispose() {
    for (const t of this.nativeTranslators.values()) {
      try {
        t.destroy?.()
      } catch {
        /* ignore */
      }
    }
    this.nativeTranslators.clear()
  }
}
