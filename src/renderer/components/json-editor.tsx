import { useEffect, useRef, type ReactNode } from 'react'
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  type CompletionContext,
  type CompletionResult
} from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { json, jsonParseLinter } from '@codemirror/lang-json'
import { bracketMatching, HighlightStyle, indentOnInput, syntaxHighlighting, syntaxTree } from '@codemirror/language'
import { linter, type Diagnostic } from '@codemirror/lint'
import { Compartment, EditorState, type Extension } from '@codemirror/state'
import { EditorView, keymap, lineNumbers, tooltips } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'
import { instanceProblems } from '@shared/topology/json-schema'
import { fillPlaceholders, maskPlaceholders, parseExample, PRIMITIVES } from '@shared/topology/placeholders'
import { schemaAt, template, type SchemaNode } from '@shared/topology/schema-tools'

/**
 * Editable JSON (CodeMirror 6). With a schema it completes keys and values and marks violations.
 * With `placeholders` it also accepts and completes primitives written as `{uuid}`.
 */
type TreeNode = ReturnType<typeof syntaxTree>['topNode']

const highlight = HighlightStyle.define([
  { tag: t.propertyName, color: 'var(--azure)' },
  { tag: t.string, color: 'var(--ok)' },
  { tag: t.number, color: '#8764b8' },
  { tag: [t.bool, t.null], color: 'var(--danger)' }
])

const theme = EditorView.theme({
  '&': { backgroundColor: 'transparent', color: 'var(--fg)', fontSize: '11.5px', maxHeight: '320px' },
  // tall enough that the completion list opens inside the editor
  '.cm-content, .cm-gutter': { minHeight: '150px' },
  '.cm-content': { fontFamily: 'var(--font-mono)', caretColor: 'var(--fg)' },
  '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--fg-muted)', border: 'none' },
  '&.cm-focused': { outline: 'none' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: 'var(--glass-select)' },
  '.cm-scroller': { overflow: 'auto' },
  '.cm-tooltip': { backgroundColor: 'var(--surface)', border: '1px solid var(--surface-line)', borderRadius: '8px' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--azure)', color: 'white' }
})

const VALUE_NODES = new Set(['Object', 'Array', 'String', 'Number', 'True', 'False', 'Null'])
const children = (node: TreeNode): TreeNode[] => {
  const out: TreeNode[] = []
  for (let c = node.firstChild; c; c = c.nextSibling) out.push(c)
  return out
}
const values = (node: TreeNode): TreeNode[] => children(node).filter((c) => VALUE_NODES.has(c.name))

function propertyName(state: EditorState, property: TreeNode): string {
  const name = property.getChild('PropertyName')
  if (!name) return ''
  const raw = state.sliceDoc(name.from, name.to)
  try {
    return JSON.parse(raw) as string
  } catch {
    return raw.replace(/^"|"$/g, '')
  }
}

/** Property names and array indexes leading to a node. */
function pathOf(state: EditorState, node: TreeNode): (string | number)[] {
  const path: (string | number)[] = []
  for (let n: TreeNode | null = node; n?.parent; n = n.parent) {
    const parent: TreeNode = n.parent
    if (parent.name === 'Property' && n.name !== 'PropertyName') path.unshift(propertyName(state, parent))
    else if (parent.name === 'Array') {
      const from = n.from
      path.unshift(values(parent).findIndex((v) => v.from === from))
    }
  }
  return path
}

function completions(schema: SchemaNode) {
  return (context: CompletionContext): CompletionResult | null => {
    const { state, pos } = context
    const word = context.matchBefore(/"?[\w$.-]*"?/)
    const from = word ? word.from : pos
    let node: TreeNode | null = syntaxTree(state).resolveInner(from, -1)
    while (node && !['Object', 'Array', 'Property', 'JsonText'].includes(node.name)) node = node.parent
    if (!node) return null
    if (!context.explicit && from === pos) return null
    const before = state.sliceDoc(0, from).trimEnd().slice(-1)

    if (node.name === 'Object' && (before === '{' || before === ',' || state.sliceDoc(from, pos).startsWith('"'))) {
      const at = schemaAt(schema, pathOf(state, node))
      const properties = (at?.['properties'] ?? {}) as Record<string, SchemaNode>
      const present = new Set(node.getChildren('Property').map((p) => propertyName(state, p)))
      const required = new Set((at?.['required'] ?? []) as string[])
      const closing = state.sliceDoc(pos, pos + 1) === '"' ? 1 : 0
      return {
        from,
        to: pos + closing,
        options: Object.entries(properties)
          .filter(([key]) => !present.has(key))
          .map(([key, value]) => ({
            label: JSON.stringify(key),
            type: 'property',
            detail: `${String(value['type'] ?? '')}${required.has(key) ? ' · required' : ''}`,
            info: typeof value['description'] === 'string' ? value['description'] : undefined,
            apply: `${JSON.stringify(key)}: ${JSON.stringify(template(schema, value))}`
          }))
      }
    }

    const path =
      node.name === 'Property'
        ? [...pathOf(state, node), propertyName(state, node)]
        : node.name === 'Array'
          ? [...pathOf(state, node), 0]
          : []
    const at = schemaAt(schema, path)
    if (!at) return null
    const options = (
      Array.isArray(at['enum'])
        ? at['enum']
        : 'const' in at
          ? [at['const']]
          : at['type'] === 'boolean'
            ? [true, false]
            : [template(schema, at)]
    ).map((v) => ({ label: JSON.stringify(v), type: 'value' }))
    const closing = state.sliceDoc(from, pos).startsWith('"') && state.sliceDoc(pos, pos + 1) === '"' ? 1 : 0
    return { from, to: pos + closing, options }
  }
}

function nodeAt(state: EditorState, pointer: string): { from: number; to: number } {
  let node: TreeNode | null = syntaxTree(state).topNode.firstChild
  for (const raw of pointer.split('/').slice(1)) {
    if (!node) break
    const step = raw.replace(/~1/g, '/').replace(/~0/g, '~')
    if (node.name === 'Array') node = values(node)[Number(step)] ?? node
    else {
      const property: TreeNode | undefined = node.getChildren('Property').find((p) => propertyName(state, p) === step)
      if (!property) break
      node = values(property)[0] ?? property
    }
  }
  if (!node) return { from: 0, to: Math.min(1, state.doc.length) }
  // mark only the opening brace of containers, so the whole document is not underlined
  return { from: node.from, to: node.name === 'Object' || node.name === 'Array' ? node.from + 1 : node.to }
}

/** Offers `{uuid}` and friends where a value goes: after typing "{" and a letter, or on Ctrl+Space. */
function placeholderCompletions(context: CompletionContext): CompletionResult | null {
  const { state, pos } = context
  const word = context.matchBefore(/\{[a-z]*/)
  const from = word ? word.from : pos
  if (!['[', ':', ','].includes(state.sliceDoc(0, from).trimEnd().slice(-1))) return null
  // a lone "{" is usually the start of an object, where Enter must stay a new line
  if (!context.explicit && (!word || word.text.length < 2)) return null
  const closing = word && state.sliceDoc(pos, pos + 1) === '}' ? 1 : 0
  return {
    from,
    to: pos + closing,
    options: Object.entries(PRIMITIVES).map(([name, p]) => ({ label: `{${name}}`, type: 'constant', detail: p.info }))
  }
}

function schemaSupport(schema: SchemaNode | undefined, placeholders: boolean): Extension {
  const syntax = jsonParseLinter()
  return [
    linter((view): Diagnostic[] => {
      if (!view.state.doc.length) return []
      const text = view.state.doc.toString()
      // masking keeps every position, so problems are still marked in the right place
      const state = placeholders ? EditorState.create({ doc: maskPlaceholders(text), extensions: [json()] }) : view.state
      const broken = syntax({ state } as EditorView)
      if (broken.length || !schema) return broken
      const value: unknown = placeholders ? fillPlaceholders(parseExample(text)) : JSON.parse(text)
      return instanceProblems(schema, value).map((p) => ({ ...nodeAt(state, p.pointer), severity: 'error', message: p.message }))
    }),
    schema || placeholders
      ? autocompletion({ override: [...(placeholders ? [placeholderCompletions] : []), ...(schema ? [completions(schema)] : [])] })
      : []
  ]
}

export default function JsonEditor({
  value,
  onChange,
  schema,
  placeholders = false,
  label
}: {
  value: string
  onChange: (value: string) => void
  schema?: SchemaNode | undefined
  placeholders?: boolean
  label: string
}): ReactNode {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const support = useRef(new Compartment())
  const latest = useRef(onChange)

  useEffect(() => {
    latest.current = onChange
  }, [onChange])

  useEffect(() => {
    if (!host.current) return
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        extensions: [
          lineNumbers(),
          // not clipped by the surrounding boxes
          tooltips({ position: 'fixed' }),
          history(),
          closeBrackets(),
          bracketMatching(),
          indentOnInput(),
          json(),
          syntaxHighlighting(highlight),
          theme,
          support.current.of([]),
          keymap.of([...closeBracketsKeymap, ...completionKeymap, ...defaultKeymap, ...historyKeymap]),
          EditorView.contentAttributes.of({ 'aria-label': label }),
          EditorView.updateListener.of((u) => u.docChanged && latest.current(u.state.doc.toString()))
        ]
      })
    })
    view.current = editor
    return () => {
      view.current = null
      editor.destroy()
    }
  }, [label])

  useEffect(() => {
    view.current?.dispatch({ effects: support.current.reconfigure(schemaSupport(schema, placeholders)) })
  }, [schema, placeholders, label])

  useEffect(() => {
    const editor = view.current
    if (!editor || editor.state.doc.toString() === value) return
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } })
  }, [value, label])

  return <div ref={host} className="select-text rounded-lg border bg-background" />
}
