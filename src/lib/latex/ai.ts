import { aiClient } from '@/lib/ai/engine'
import type { LatexDiagnostic, LatexProjectSettings } from '@/types/latex'

export interface LatexAiSuggestion {
  explanation: string
  suggestedCode?: string
  source: 'heuristic' | 'local-llm' | 'endpoint'
}

/** Deterministic instant Error Assist heuristics for common LaTeX errors */
function heuristicErrorAssist(diag: LatexDiagnostic, lineText: string): LatexAiSuggestion | null {
  const msg = diag.message.toLowerCase()

  if (msg.includes('unclosed environment') || msg.includes('environment mismatch')) {
    const envMatch = diag.message.match(/\\begin\{([^}]+)\}/)
    const env = envMatch?.[1] || 'document'
    return {
      explanation: `The environment \`${env}\` was opened without a matching \`\\end{${env}}\`. Add the closing command after the environment body.`,
      suggestedCode: `${lineText}\n\\end{${env}}`,
      source: 'heuristic',
    }
  }

  if (msg.includes('unexpected \\end')) {
    return {
      explanation: 'There is an extra `\\end{...}` with no matching `\\begin{...}`. Remove this redundant closing tag or restore its opening `\\begin{...}`.',
      suggestedCode: `% Removed unmatched closing tag`,
      source: 'heuristic',
    }
  }

  if (msg.includes('undefined control sequence')) {
    if (/\\(includegraphics)/.test(lineText)) {
      return {
        explanation: '`\\includegraphics` requires the `graphicx` package in your preamble.',
        suggestedCode: `\\usepackage{graphicx}`,
        source: 'heuristic',
      }
    }
    if (/\\(text|align|eqref|mathbb|mathcal)/.test(lineText)) {
      return {
        explanation: 'This math command requires `amsmath` / `amssymb` in your document preamble.',
        suggestedCode: `\\usepackage{amsmath,amssymb}`,
        source: 'heuristic',
      }
    }
  }

  if (msg.includes('citation key') && msg.includes('not found')) {
    const key = diag.message.match(/'([^']+)'/)?.[1] || 'ref2026'
    return {
      explanation: `Citation key \`${key}\` is missing from your \`.bib\` file. Add the BibTeX entry below to \`references.bib\` or use the DOI Fetcher in the Bibliography panel.`,
      suggestedCode: `@article{${key},\n  author  = {Author Name},\n  title   = {Paper Title},\n  journal = {Journal Name},\n  year    = {2026}\n}`,
      source: 'heuristic',
    }
  }

  if (msg.includes('reference') && msg.includes('not defined')) {
    const lbl = diag.message.match(/'([^']+)'/)?.[1] || 'sec:label'
    return {
      explanation: `No \`\\label{${lbl}}\` was found in the project. Add \`\\label{${lbl}}\` inside the target section, table, figure, or equation.`,
      suggestedCode: `\\label{${lbl}}`,
      source: 'heuristic',
    }
  }

  return null
}

async function callEndpoint(settings: LatexProjectSettings, systemPrompt: string, userPrompt: string): Promise<string> {
  const url = settings.aiEndpointUrl.trim().replace(/\/+$/, '')
  if (!url) throw new Error('Enterprise AI endpoint URL is not configured.')
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (settings.aiEndpointKey) headers.Authorization = `Bearer ${settings.aiEndpointKey}`

  const resp = await fetch(`${url}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: settings.aiEndpointModel || 'qwen2.5:3b',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.2,
    }),
  })
  if (!resp.ok) throw new Error(`AI endpoint error (HTTP ${resp.status})`)
  const data = (await resp.json()) as { choices?: { message?: { content?: string } }[] }
  return data.choices?.[0]?.message?.content?.trim() || ''
}

export async function runLatexErrorAssist(
  diag: LatexDiagnostic,
  sourceContent: string,
  settings: LatexProjectSettings,
): Promise<LatexAiSuggestion> {
  const lines = sourceContent.split(/\r?\n/)
  const lineText = lines[Math.max(0, diag.line - 1)] || ''
  const context = lines.slice(Math.max(0, diag.line - 4), Math.min(lines.length, diag.line + 4)).join('\n')

  if (settings.aiPolicy === 'disabled') {
    const h = heuristicErrorAssist(diag, lineText)
    return (
      h ?? {
        explanation: 'AI assistance is disabled by your workspace policy. Check the TeX log and surrounding lines manually.',
        source: 'heuristic',
      }
    )
  }

  const system = 'You are an expert LaTeX compiler assistant (Overleaf Error Assist). Give a concise 2-sentence explanation and a corrected LaTeX snippet.'
  const user = `File: ${diag.filePath}, Line ${diag.line}\nError: ${diag.message}\nContext:\n${context}`

  if (settings.aiPolicy === 'endpoint' && settings.aiEndpointUrl) {
    try {
      const reply = await callEndpoint(settings, system, user)
      return { explanation: reply, source: 'endpoint' }
    } catch {
      // Fall through to heuristic
    }
  }

  if (settings.aiPolicy === 'local' && aiClient.loadedModels.size > 0) {
    const modelId = Array.from(aiClient.loadedModels)[0]
    try {
      const reply = await aiClient.generate(
        modelId,
        [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        240,
      )
      return { explanation: reply.trim(), source: 'local-llm' }
    } catch {
      // Fall through to heuristic
    }
  }

  return (
    heuristicErrorAssist(diag, lineText) ?? {
      explanation: `Review line ${diag.line} in ${diag.filePath}: "${diag.message}". Load a local model in Offline Models (/models) or configure an Ollama/OpenAI endpoint in Project Settings for deep AI rewrites.`,
      source: 'heuristic',
    }
  )
}

export async function runLatexCopilot(
  prompt: string,
  selectedCode: string,
  settings: LatexProjectSettings,
): Promise<string> {
  if (settings.aiPolicy === 'disabled') {
    throw new Error('AI Copilot is disabled by workspace AI Policy (Project Settings → AI Policy).')
  }

  const system =
    'You are PaperFlow Overleaf AI Copilot. Return clean, compilable LaTeX code or concise academic writing improvements.'
  const user = selectedCode
    ? `Task: ${prompt}\n\nSelected LaTeX:\n${selectedCode}`
    : `Task: ${prompt}`

  if (settings.aiPolicy === 'endpoint' && settings.aiEndpointUrl) {
    return callEndpoint(settings, system, user)
  }

  if (aiClient.loadedModels.size > 0) {
    const modelId = Array.from(aiClient.loadedModels)[0]
    return aiClient.generate(
      modelId,
      [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      360,
    )
  }

  // Instant built-in LaTeX code generator fallback for common prompts so it works immediately offline!
  const lower = prompt.toLowerCase()
  if (lower.includes('table')) {
    return `\\begin{table}[h]\n\\centering\n\\caption{Summary Results}\n\\label{tab:summary}\n\\begin{tabular}{lcc}\n\\toprule\nMethod & Accuracy (\\%) & Latency (ms) \\\\\n\\midrule\nBaseline & 88.4 & 142 \\\\\nProposed & \\textbf{94.7} & \\textbf{38} \\\\\n\\bottomrule\n\\end{tabular}\n\\end{table}`
  }
  if (lower.includes('equation') || lower.includes('matrix') || lower.includes('formula')) {
    return `\\begin{equation}\n\\label{eq:attention}\n\\mathrm{Attention}(Q, K, V) = \\mathrm{softmax}\\left(\\frac{QK^T}{\\sqrt{d_k}}\\right) V\n\\end{equation}`
  }
  if (lower.includes('figure') || lower.includes('image')) {
    return `\\begin{figure}[h]\n\\centering\n\\includegraphics[width=0.8\\linewidth]{figure.png}\n\\caption{System architecture overview.}\n\\label{fig:arch}\n\\end{figure}`
  }
  if (lower.includes('paraphrase') || lower.includes('academic') || lower.includes('improve')) {
    return selectedCode
      ? `% Academic polish suggestion (load a local LLM in /models for full neural rewriting):\n${selectedCode}`
      : '% Select a paragraph in the editor or load Qwen2.5 in Offline Models (/models) for full AI academic rewriting.'
  }
  return `% Generated LaTeX template for: ${prompt}\n\\section{${prompt.slice(0, 40)}}\n% Load a local model in Offline Models (/models) or configure Ollama in Settings for full generative AI.`
}
