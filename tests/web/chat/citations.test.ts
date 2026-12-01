import { describe, expect, it, vi } from 'vitest'
import {
  citedNumbers,
  hasBareCitation,
  isCitationLabel,
  remarkBareCitations,
} from '../../../src/web/chat/citations.ts'
import {
  numberedSources,
  sourceHost,
  toolSources,
} from '../../../src/web/chat/sources.ts'

const sources = [
  { url: 'https://a.test/x', title: 'A' },
  { url: 'https://b.test/y', title: 'B' },
  { url: '/c/abc', title: 'Chat', kind: 'chat' as const },
]

describe('isCitationLabel', () => {
  it('accepts a bare or bracketed number only', () => {
    expect(['1', '[2]', '12'].map(isCitationLabel)).toEqual([true, true, true])
    expect(
      ['', 'the guide', '1a', '[[1]]', '1234'].map(isCitationLabel),
    ).toEqual([false, false, false, false, false])
  })
})

describe('citedNumbers', () => {
  vi.stubGlobal('location', { origin: 'http://localhost:3000' })

  it('lists the sources cited by number, once each, by their place in the list', () => {
    const text =
      'One [1](https://b.test/y) and again [[2]](https://b.test/y#top), then [3](/c/abc) and [1](https://a.test/x).'
    expect(citedNumbers(text, sources)).toEqual([2, 3, 1])
  })

  it('ignores links to other pages, and links with words', () => {
    const text =
      '[1](https://elsewhere.test/) and [the guide](https://a.test/x) and plain [1].'
    expect(citedNumbers(text, sources)).toEqual([])
  })
})

describe('sourceHost', () => {
  it('names the site, or the kind of source', () => {
    expect(sourceHost(sources[0]!)).toBe('a.test')
    expect(sourceHost(sources[2]!)).toBe('Your chats')
    expect(sourceHost({ url: '/api/files/f', title: 'f', kind: 'file' })).toBe(
      'Project file',
    )
  })
})

// As a numbered web search answers (title, address and snippet to a result).
const search = (...urls: string[]) => ({
  callId: urls.join(),
  name: 'toolbox__web_search',
  arguments: '{"query":"q"}',
  output: `${urls.length} web results for "q"\n\n${urls
    .map(
      (url, i) =>
        `${i + 1}. Page ${i + 1} (draft) (${new URL(url).host}, May 1, 2026)\n   ${url}\n   About ${i + 1}.`,
    )
    .join('\n\n')}`,
})

describe('numbered search results', () => {
  it('are sources, with their numbers, titles and snippets', () => {
    expect(toolSources(search('https://a.test/x'))).toEqual([
      {
        url: 'https://a.test/x',
        title: 'Page 1 (draft)',
        snippet: 'About 1.',
        ref: 1,
      },
    ])
  })

  it('gives each number its page, unless two searches differ over it', () => {
    expect([
      ...numberedSources([
        search('https://a.test/', 'https://b.test/'),
        search('https://c.test/', 'https://b.test/', 'https://d.test/'),
      ]),
    ]).toEqual([
      [2, 'https://b.test/'],
      [3, 'https://d.test/'],
    ])
  })
})

describe('bare citations', () => {
  const numbered = new Map([
    [1, 'https://a.test/'],
    [8, 'https://b.test/'],
  ])
  const run = (children: object[]) => {
    const tree = { type: 'paragraph', children: structuredClone(children) }
    remarkBareCitations(numbered)()(tree as never)
    return tree.children
  }
  const text = (value: string) => ({ type: 'text', value })
  const link = (url: string, label: string) => ({
    type: 'link',
    url,
    children: [text(label)],
  })

  it('links a known number, also in a group, keeping the text around it', () => {
    expect(run([text('Rooted [8]. Both [1, 8][1]')])).toEqual([
      text('Rooted '),
      link('https://b.test/', '8'),
      text('. Both '),
      link('https://a.test/', '1'),
      link('https://b.test/', '8'),
      link('https://a.test/', '1'),
    ])
  })

  it('leaves unknown numbers, indexes, code and links as they are', () => {
    const kept = [
      text('See [4], [1, 4] and items[1].'),
      { type: 'inlineCode', value: 'x = [1]' },
      link('https://c.test/', 'note [1]'),
    ]
    expect(run(kept)).toEqual(kept)
  })

  it('says whether a text has one', () => {
    expect(hasBareCitation('So [1].', numbered)).toBe(true)
    expect(hasBareCitation('So [4] or [1](https://a.test/).', numbered)).toBe(
      false,
    )
  })
})
