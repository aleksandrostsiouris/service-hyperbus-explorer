import type { BodyKind } from '@shared/types'

/** Detect JSON / XML / text / binary. Binary bodies are returned as base64. */
export function mapBody(raw: unknown): { body: string; bodyKind: BodyKind; size: number } {
  const fromText = (text: string, size: number): { body: string; bodyKind: BodyKind; size: number } => {
    try {
      return { body: JSON.stringify(JSON.parse(text), null, 2), bodyKind: 'json', size }
    } catch {
      const trimmed = text.trim()
      const looksXml = trimmed.startsWith('<') && trimmed.endsWith('>')
      return { body: text, bodyKind: looksXml ? 'xml' : 'text', size }
    }
  }
  if (typeof raw === 'string') return fromText(raw, Buffer.byteLength(raw))
  if (raw instanceof Uint8Array) {
    const buf = Buffer.from(raw)
    try {
      return fromText(new TextDecoder('utf-8', { fatal: true }).decode(buf), buf.length)
    } catch {
      return { body: buf.toString('base64'), bodyKind: 'binary', size: buf.length }
    }
  }
  const text = JSON.stringify(raw ?? null)
  return { body: JSON.stringify(raw ?? null, null, 2), bodyKind: 'json', size: Buffer.byteLength(text) }
}
