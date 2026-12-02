import { useEffect, useRef, type ReactNode } from 'react'
import { json } from '@codemirror/lang-json'
import { xml } from '@codemirror/lang-xml'
import { foldGutter, HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorState, type Extension } from '@codemirror/state'
import { EditorView, lineNumbers } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'

/**
 * Read-only code viewer (CodeMirror 6). Loaded lazily via React.lazy from the detail pane.
 * Colors come from the Azure palette CSS variables so light/dark follow the app theme.
 */
const highlight = HighlightStyle.define([
  { tag: [t.propertyName, t.tagName], color: 'var(--azure)' },
  { tag: [t.string, t.attributeValue], color: 'var(--ok)' },
  { tag: [t.number], color: '#8764b8' },
  { tag: [t.bool, t.null, t.keyword], color: 'var(--danger)' },
  { tag: [t.attributeName], color: '#8764b8' },
  { tag: [t.comment, t.meta, t.angleBracket, t.punctuation], color: 'var(--fg-muted)' }
])

const theme = EditorView.theme({
  '&': { backgroundColor: 'transparent', color: 'var(--fg)', fontSize: '11.5px' },
  '.cm-content': { fontFamily: 'var(--font-mono)', caretColor: 'transparent' },
  '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--fg-muted)', border: 'none' },
  '&.cm-focused': { outline: 'none' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: 'var(--glass-select)' },
  '.cm-scroller': { overflow: 'auto' }
})

export type CodeLanguage = 'json' | 'xml' | 'text'

export default function CodeViewer({ value, language }: { value: string; language: CodeLanguage }): ReactNode {
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!host.current) return
    const extensions: Extension[] = [
      EditorState.readOnly.of(true),
      EditorView.editable.of(false),
      EditorView.lineWrapping,
      lineNumbers(),
      foldGutter(),
      syntaxHighlighting(highlight),
      theme
    ]
    if (language === 'json') extensions.push(json())
    if (language === 'xml') extensions.push(xml())
    const view = new EditorView({ parent: host.current, state: EditorState.create({ doc: value, extensions }) })
    return () => view.destroy()
  }, [value, language])

  return <div ref={host} className="select-text" />
}
