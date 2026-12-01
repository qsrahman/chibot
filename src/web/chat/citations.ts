import { sourceKey } from './sourcesContext.ts'
import type { Source } from './sources.ts'

/**
 * A citation is a link to one of the answer's sources whose text is only its
 * number: `[1](https://…)` or `[[1]](https://…)`. The model can't know the
 * numbers the chat gives its sources (a tool's output isn't numbered), but it
 * knows the address, so the address is what ties a claim to a source, and the
 * number shown is the source's place in the answer's list.
 */
export const isCitationLabel = (text: string) => /^\[?\d{1,3}\]?$/.test(text)

/** The numbers (1-based) of the sources the text cites, in order, once each. */
export function citedNumbers(text: string, sources: Source[]): number[] {
  const keys = sources.map((s) => sourceKey(s.url))
  const cited = new Set<number>()
  for (const [, label, href] of text.matchAll(
    /\[(\[?\d{1,3}\]?)\]\(([^)\s]+)\)/g,
  )) {
    const at = keys.indexOf(sourceKey(href!))
    if (at >= 0 && isCitationLabel(label!)) cited.add(at + 1)
  }
  return [...cited]
}

// "[4]" or "[7, 8]" written as plain text. Not after a letter or digit, which
// is an index (`items[1]`), nor before "(", which is already a link.
const BARE = /(?<!\w)\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\](?!\()/g

const numbersIn = (group: string) => group.split(',').map(Number)

/** Whether the text has a bare number that stands for a numbered result. */
export const hasBareCitation = (text: string, numbered: Map<number, string>) =>
  [...text.matchAll(BARE)].some(([, group]) =>
    numbersIn(group!).every((n) => numbered.has(n)),
  )

interface Node {
  type: string
  value?: string
  url?: string
  children?: Node[]
}

/** One run of text, with the bare numbers that are known made into links. */
function linked(node: Node, numbered: Map<number, string>): Node[] {
  const text = node.value!
  const out: Node[] = []
  let end = 0
  for (const match of text.matchAll(BARE)) {
    const numbers = numbersIn(match[1]!)
    if (!numbers.every((n) => numbered.has(n))) continue
    if (match.index > end) {
      out.push({ type: 'text', value: text.slice(end, match.index) })
    }
    for (const n of numbers) {
      out.push({
        type: 'link',
        url: numbered.get(n)!,
        children: [{ type: 'text', value: String(n) }],
      })
    }
    end = match.index + match[0].length
  }
  if (end === 0) return [node]
  if (end < text.length) out.push({ type: 'text', value: text.slice(end) })
  return out
}

/**
 * A remark plugin for models that cite a search's numbered results as "[4]"
 * rather than with the link they were asked for: each such number becomes that
 * link, which the chat then shows as a citation. Code and links are left alone.
 */
export function remarkBareCitations(numbered: Map<number, string>) {
  const turn = (node: Node) => {
    if (node.type === 'link' || node.type === 'linkReference') return
    node.children?.forEach(turn)
    if (node.children) {
      node.children = node.children.flatMap((child) =>
        child.type === 'text' ? linked(child, numbered) : [child],
      )
    }
  }
  return () => (tree: Node) => turn(tree)
}
