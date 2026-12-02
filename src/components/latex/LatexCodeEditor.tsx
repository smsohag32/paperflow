import * as React from 'react'
import { Compartment, EditorState, StateEffect, StateField, type Extension } from '@codemirror/state'
import {
  EditorView,
  Decoration,
  type DecorationSet,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab, undo as cmUndo, redo as cmRedo } from '@codemirror/commands'
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  syntaxHighlighting,
  defaultHighlightStyle,
} from '@codemirror/language'
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  type CompletionContext,
} from '@codemirror/autocomplete'
import { openSearchPanel, searchKeymap, highlightSelectionMatches } from '@codemirror/search'
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint'
import { oneDark } from '@codemirror/theme-one-dark'
import { latex, latexCompletionSource } from 'codemirror-lang-latex'
import * as Y from 'yjs'
import { yCollab } from 'y-codemirror.next'
import type { BibEntry, LatexDiagnostic } from '@/types/latex'

const setSyncFlashEffect = StateEffect.define<{ from: number; to: number; lineFrom: number } | null>()

const syncFlashField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none
  },
  update(decos, tr) {
    decos = decos.map(tr.changes)
    for (const eff of tr.effects) {
      if (eff.is(setSyncFlashEffect)) {
        if (!eff.value) return Decoration.none
        const { from, to, lineFrom } = eff.value
        const items = [Decoration.line({ class: 'cm-synctex-line-flash' }).range(lineFrom)]
        if (to > from) {
          items.push(Decoration.mark({ class: 'cm-synctex-text-flash' }).range(from, to))
        }
        return Decoration.set(items, true)
      }
    }
    return decos
  },
  provide: (f) => EditorView.decorations.from(f),
})

export interface LatexEditorHandle {
  insertText: (text: string) => void
  wrapSelection: (before: string, after: string, placeholder?: string) => void
  jumpToLine: (line: number) => void
  highlightAndReveal: (line: number, matchedText?: string) => void
  getSelection: () => { text: string; from: number; to: number; line: number }
  getCurrentLine: () => number
  undo: () => void
  redo: () => void
  openSearch: () => void
  focus: () => void
}

interface LatexCodeEditorProps {
  value: string
  filePath: string
  readOnly?: boolean
  dark: boolean
  fontSize: number
  wordWrap: boolean
  tabSize: number
  labels: string[]
  bibEntries: BibEntry[]
  imagePaths: string[]
  diagnostics: LatexDiagnostic[]
  /** Optional Yjs room key for live multi-tab / collaborative CRDT sync */
  collabRoomId?: string | null
  collabUserName?: string
  collabUserColor?: string
  onChange: (nextValue: string, meta?: { inserted: string; deleted: string; line: number; from: number; to: number }) => void
  onCursorLineChange?: (line: number) => void
  onSaveShortcut?: () => void
}

export const LatexCodeEditor = React.forwardRef<LatexEditorHandle, LatexCodeEditorProps>(function LatexCodeEditor(
  {
    value,
    filePath,
    readOnly = false,
    dark,
    fontSize,
    wordWrap,
    tabSize,
    labels,
    bibEntries,
    imagePaths,
    diagnostics,
    collabRoomId,
    collabUserName = 'You',
    collabUserColor = '#5e6ad2',
    onChange,
    onCursorLineChange,
    onSaveShortcut,
  },
  ref,
) {
  const hostRef = React.useRef<HTMLDivElement | null>(null)
  const viewRef = React.useRef<EditorView | null>(null)
  const onChangeRef = React.useRef(onChange)
  const onCursorRef = React.useRef(onCursorLineChange)
  const onSaveRef = React.useRef(onSaveShortcut)
  const labelsRef = React.useRef(labels)
  const bibRef = React.useRef(bibEntries)
  const imagesRef = React.useRef(imagePaths)
  const diagnosticsRef = React.useRef(diagnostics)
  const filePathRef = React.useRef(filePath)
  const isExternalUpdateRef = React.useRef(false)

  onChangeRef.current = onChange
  onCursorRef.current = onCursorLineChange
  onSaveRef.current = onSaveShortcut
  labelsRef.current = labels
  bibRef.current = bibEntries
  imagesRef.current = imagePaths
  diagnosticsRef.current = diagnostics
  filePathRef.current = filePath

  const themeComp = React.useMemo(() => new Compartment(), [])
  const wrapComp = React.useMemo(() => new Compartment(), [])
  const fontComp = React.useMemo(() => new Compartment(), [])
  const readOnlyComp = React.useMemo(() => new Compartment(), [])

  const projectCompletions = React.useCallback((context: CompletionContext) => {
    const before = context.matchBefore(/\\(?:eq|page|auto|c)?ref\{[^}]*|\\cite[a-z]*\{[^}]*|\\includegraphics(?:\[[^\]]*\])?\{[^}]*/)
    if (!before) return null
    const text = before.text
    const braceIdx = text.lastIndexOf('{')
    if (braceIdx < 0) return null
    const from = before.from + braceIdx + 1

    if (text.startsWith('\\cite')) {
      return {
        from,
        options: bibRef.current.map((b) => ({
          label: b.key,
          type: 'constant',
          detail: `${b.author.split(' ')[0]} (${b.year || 'n.d.'})`,
          info: b.title,
        })),
      }
    }
    if (text.startsWith('\\includegraphics')) {
      return {
        from,
        options: imagesRef.current.map((p) => ({
          label: p,
          type: 'text',
          detail: 'Project image',
        })),
      }
    }
    return {
      from,
      options: labelsRef.current.map((l) => ({
        label: l,
        type: 'variable',
        detail: 'Label',
      })),
    }
  }, [])

  React.useEffect(() => {
    const host = hostRef.current
    if (!host) return

    // Optional Yjs CRDT document + BroadcastChannel sync for instant local/multi-tab collaboration
    let ydoc: Y.Doc | null = null
    let channel: BroadcastChannel | null = null
    const collabExtensions: Extension[] = []

    if (collabRoomId) {
      ydoc = new Y.Doc()
      const ytext = ydoc.getText(`file:${filePath}`)
      if (ytext.length === 0 && value) {
        ytext.insert(0, value)
      }
      const undoManager = new Y.UndoManager(ytext)
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(`paperflow-latex-collab:${collabRoomId}:${filePath}`)
        ydoc.on('update', (update: Uint8Array, origin: unknown) => {
          if (origin !== 'remote') {
            channel?.postMessage({ type: 'update', update: Array.from(update) })
          }
        })
        channel.onmessage = (ev: MessageEvent<{ type: string; update?: number[] }>) => {
          if (ev.data?.type === 'update' && ev.data.update && ydoc) {
            Y.applyUpdate(ydoc, new Uint8Array(ev.data.update), 'remote')
          }
        }
      }
      collabExtensions.push(yCollab(ytext, null, { undoManager }))
    }

    const customLinter = linter((view) => {
      const result: Diagnostic[] = []
      const doc = view.state.doc
      for (const d of diagnosticsRef.current) {
        if (d.filePath !== filePathRef.current) continue
        const lineNum = Math.min(Math.max(1, d.line), doc.lines)
        const lineInfo = doc.line(lineNum)
        result.push({
          from: lineInfo.from,
          to: Math.max(lineInfo.from, lineInfo.to),
          severity: d.severity,
          message: d.message,
          source: d.rule || 'LaTeX',
        })
      }
      return result
    })

    const saveKeymap = keymap.of([
      {
        key: 'Mod-s',
        run: () => {
          onSaveRef.current?.()
          return true
        },
      },
    ])

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        drawSelection(),
        dropCursor(),
        rectangularSelection(),
        crosshairCursor(),
        highlightSelectionMatches(),
        foldGutter(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        ...(!collabRoomId ? [history()] : []),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        latex({
          autoCloseTags: true,
          autoCloseBrackets: true,
          enableLinting: false,
          enableTooltips: true,
          enableAutocomplete: false,
          fileName: filePath,
        }),
        autocompletion({ override: [projectCompletions, latexCompletionSource(true)], activateOnTyping: true }),
        customLinter,
        lintGutter(),
        saveKeymap,
        keymap.of([
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...foldKeymap,
          ...completionKeymap,
          indentWithTab,
        ]),
        EditorState.tabSize.of(tabSize),
        themeComp.of(
          dark
            ? oneDark
            : EditorView.theme({
                '&': { backgroundColor: '#ffffff', color: '#1f2328' },
                '.cm-gutters': { backgroundColor: '#f6f8fa', color: '#6e7781', borderRight: '1px solid #e5e7eb' },
                '.cm-activeLine': { backgroundColor: '#f3f6ff' },
                '.cm-activeLineGutter': { backgroundColor: '#eaefff' },
              }),
        ),
        wrapComp.of(wordWrap ? EditorView.lineWrapping : []),
        fontComp.of(
          EditorView.theme({
            '&': { height: '100%', fontSize: `${fontSize}px`, fontFamily: 'var(--font-mono)' },
            '.cm-scroller': { overflow: 'auto', lineHeight: '1.6' },
            '.cm-content': { padding: '12px 0' },
            '.cm-synctex-line-flash': {
              backgroundColor: 'rgba(16, 185, 129, 0.16) !important',
              boxShadow: 'inset 3px 0 0 #10b981',
              transition: 'background-color 0.4s ease',
            },
            '.cm-synctex-text-flash': {
              backgroundColor: 'rgba(250, 204, 21, 0.38)',
              borderRadius: '3px',
              boxShadow: '0 0 0 1px rgba(234, 179, 8, 0.75)',
            },
          }),
        ),
        syncFlashField,
        readOnlyComp.of(EditorState.readOnly.of(readOnly)),
        EditorView.updateListener.of((update) => {
          if (update.selectionSet) {
            const line = update.state.doc.lineAt(update.state.selection.main.head).number
            onCursorRef.current?.(line)
          }
          if (update.docChanged && !isExternalUpdateRef.current) {
            const nextVal = update.state.doc.toString()
            let inserted = ''
            let deleted = ''
            let changeFrom = 0
            let changeTo = 0
            update.changes.iterChanges((fromA, toA, _fromB, _toB, ins) => {
              changeFrom = fromA
              changeTo = toA
              deleted += update.startState.doc.sliceString(fromA, toA)
              inserted += ins.toString()
            })
            const line = update.state.doc.lineAt(Math.min(changeFrom, update.state.doc.length)).number
            onChangeRef.current(nextVal, { inserted, deleted, line, from: changeFrom, to: changeTo })
          }
        }),
        ...collabExtensions,
      ],
    })

    const view = new EditorView({ state, parent: host })
    viewRef.current = view

    return () => {
      view.destroy()
      viewRef.current = null
      channel?.close()
      ydoc?.destroy()
    }
    // Recreate editor cleanly when switching file or collab room
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath, collabRoomId, collabUserName, collabUserColor])

  // Sync external document updates (e.g. from Visual Mode, AI fix, or Snapshot Restore)
  React.useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const current = view.state.doc.toString()
    if (current === value) return
    isExternalUpdateRef.current = true
    view.dispatch({
      changes: { from: 0, to: current.length, insert: value },
    })
    isExternalUpdateRef.current = false
  }, [value])

  // Dynamic theme/font/wrap/readOnly updates without remounting
  React.useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: [
        themeComp.reconfigure(
          dark
            ? oneDark
            : EditorView.theme({
                '&': { backgroundColor: '#ffffff', color: '#1f2328' },
                '.cm-gutters': { backgroundColor: '#f6f8fa', color: '#6e7781', borderRight: '1px solid #e5e7eb' },
                '.cm-activeLine': { backgroundColor: '#f3f6ff' },
                '.cm-activeLineGutter': { backgroundColor: '#eaefff' },
              }),
        ),
        wrapComp.reconfigure(wordWrap ? EditorView.lineWrapping : []),
        fontComp.reconfigure(
          EditorView.theme({
            '&': { height: '100%', fontSize: `${fontSize}px`, fontFamily: 'var(--font-mono)' },
            '.cm-scroller': { overflow: 'auto', lineHeight: '1.6' },
            '.cm-content': { padding: '12px 0' },
          }),
        ),
        readOnlyComp.reconfigure(EditorState.readOnly.of(readOnly)),
      ],
    })
  }, [dark, wordWrap, fontSize, readOnly, themeComp, wrapComp, fontComp, readOnlyComp])

  React.useImperativeHandle(ref, () => ({
    insertText(text: string) {
      const view = viewRef.current
      if (!view) return
      const { from, to } = view.state.selection.main
      view.dispatch({
        changes: { from, to, insert: text },
        selection: { anchor: from + text.length },
      })
      view.focus()
    },
    wrapSelection(before: string, after: string, placeholder = 'text') {
      const view = viewRef.current
      if (!view) return
      const { from, to } = view.state.selection.main
      const selected = view.state.doc.sliceString(from, to) || placeholder
      const insert = `${before}${selected}${after}`
      view.dispatch({
        changes: { from, to, insert },
        selection: { anchor: from + before.length, head: from + before.length + selected.length },
      })
      view.focus()
    },
    jumpToLine(line: number) {
      const view = viewRef.current
      if (!view) return
      const safeLine = Math.min(Math.max(1, line), view.state.doc.lines)
      const info = view.state.doc.line(safeLine)
      view.dispatch({
        selection: { anchor: info.from },
        effects: EditorView.scrollIntoView(info.from, { y: 'center' }),
      })
      view.focus()
    },
    highlightAndReveal(line: number, matchedText?: string) {
      const view = viewRef.current
      if (!view) return
      const doc = view.state.doc
      const safeLine = Math.min(Math.max(1, line), doc.lines)
      let targetLineInfo = doc.line(safeLine)
      let matchFrom = targetLineInfo.from
      let matchTo = targetLineInfo.to

      const query = matchedText?.replace(/\s+/g, ' ').trim()
      if (query && query.length >= 2) {
        // Search near the SyncTeX line first, then fall back to full document
        const fullText = doc.toString()
        const lowerFull = fullText.toLowerCase()
        const words = query.split(' ').filter((w) => w.length >= 2)
        const candidates = [query.toLowerCase(), words.slice(0, 4).join(' ').toLowerCase(), words[0]?.toLowerCase()].filter(
          (c): c is string => Boolean(c && c.length >= 2),
        )

        const winStartLine = Math.max(1, safeLine - 18)
        const winEndLine = Math.min(doc.lines, safeLine + 18)
        const winFrom = doc.line(winStartLine).from
        const winTo = doc.line(winEndLine).to
        const lowerWin = lowerFull.slice(winFrom, winTo)

        let foundIdx = -1
        let foundLen = 0
        for (const cand of candidates) {
          const inWin = lowerWin.indexOf(cand)
          if (inWin >= 0) {
            foundIdx = winFrom + inWin
            foundLen = cand.length
            break
          }
        }
        if (foundIdx < 0) {
          for (const cand of candidates) {
            const globalIdx = lowerFull.indexOf(cand)
            if (globalIdx >= 0) {
              foundIdx = globalIdx
              foundLen = cand.length
              break
            }
          }
        }
        if (foundIdx >= 0) {
          matchFrom = foundIdx
          matchTo = Math.min(doc.length, foundIdx + foundLen)
          targetLineInfo = doc.lineAt(matchFrom)
        }
      }

      view.dispatch({
        selection: { anchor: matchFrom, head: matchTo },
        effects: [
          EditorView.scrollIntoView(matchFrom, { y: 'center' }),
          setSyncFlashEffect.of({ from: matchFrom, to: matchTo, lineFrom: targetLineInfo.from }),
        ],
      })
      view.focus()

      window.setTimeout(() => {
        if (viewRef.current === view) {
          view.dispatch({ effects: setSyncFlashEffect.of(null) })
        }
      }, 2400)
    },
    getSelection() {
      const view = viewRef.current
      if (!view) return { text: '', from: 0, to: 0, line: 1 }
      const { from, to } = view.state.selection.main
      return {
        text: view.state.doc.sliceString(from, to),
        from,
        to,
        line: view.state.doc.lineAt(from).number,
      }
    },
    getCurrentLine() {
      const view = viewRef.current
      if (!view) return 1
      return view.state.doc.lineAt(view.state.selection.main.head).number
    },
    undo() {
      if (viewRef.current) cmUndo(viewRef.current)
    },
    redo() {
      if (viewRef.current) cmRedo(viewRef.current)
    },
    openSearch() {
      if (viewRef.current) openSearchPanel(viewRef.current)
    },
    focus() {
      viewRef.current?.focus()
    },
  }))

  return <div ref={hostRef} className="h-full w-full overflow-hidden" />
})
