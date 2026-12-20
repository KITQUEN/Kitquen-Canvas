import { describe, expect, it } from 'vitest'
import { findSkillTokens, hasGrafToken, parseMarkdown, resolveLink } from '../src/shared/mdlinks'
import type { ResolveIndex } from '../src/shared/mdlinks'

describe('parseMarkdown', () => {
  it.each([
    ['[[Note]]', { target: 'Note', embed: false }],
    ['[[Note|alias]]', { target: 'Note', alias: 'alias', embed: false }],
    ['[[Note#Heading]]', { target: 'Note', heading: 'Heading', embed: false }],
    ['[[#Heading]]', { target: '', heading: 'Heading', embed: false }],
    ['![[embed]]', { target: 'embed', embed: true }],
    ['[[folder/Note]]', { target: 'folder/Note', embed: false }]
  ] as const)('parses %s as a wikilink', (raw, fields) => {
    expect(parseMarkdown(raw, 'Source.md').links).toEqual([
      { kind: 'wikilink', raw, ...fields }
    ])
  })

  it.each([
    ['[x](../a/b.md#h)', '../a/b.md', 'h'],
    ['[x](b%20c.md)', 'b c.md', undefined]
  ])('parses %s as a relative Markdown link', (raw, target, heading) => {
    expect(parseMarkdown(raw, 'Source.md').links).toEqual([
      { kind: 'markdown', raw, target, heading, alias: 'x', embed: false }
    ])
  })

  it('ignores HTTP and HTTPS links', () => {
    const body = '[one](http://example.com/note.md) [two](https://example.com/note.md#h) [[Visible]]'

    expect(parseMarkdown(body, 'Source.md').links.map((link) => link.target)).toEqual(['Visible'])
  })

  it.each([
    ['backtick fences', '```md\n[[Hidden]] [hidden](hidden.md)\n```'],
    ['tilde fences', '~~~md\n[[Hidden]] [hidden](hidden.md)\n~~~'],
    ['inline code', '`[[Hidden]] [hidden](hidden.md)`']
  ])('ignores links inside %s', (_description, code) => {
    const body = `${code}\n[[Visible]] [visible](visible.md)`

    expect(parseMarkdown(body, 'Source.md').links.map((link) => link.target)).toEqual([
      'Visible',
      'visible.md'
    ])
  })

  it.each([
    ['an inline list', 'aliases: ["First alias", Second]'],
    ['a dash list', "aliases:\n  - 'First alias'\n  - Second"]
  ])('reads the frontmatter title and aliases from %s', (_description, aliases) => {
    const body = '# Heading\n[[Visible]]'
    const source = `---\ntitle: "Display title"\n${aliases}\n---\n${body}`

    expect(parseMarkdown(source, 'File name.md')).toMatchObject({
      title: 'Display title',
      aliases: ['First alias', 'Second'],
      body
    })
  })
})

describe('resolveLink', () => {
  const index: ResolveIndex = {
    files: ['incoming/Source.md', 'other/Note.md', 'folder/Note.md', 'a/b.md', 'incoming/b c.md'],
    aliases: new Map([['alternate name', ['folder/Note.md']]])
  }

  it('returns both candidates when the same filename occurs in different folders', () => {
    const [link] = parseMarkdown('[[Note]]', 'Source.md').links

    expect(resolveLink(link, 'incoming/Source.md', index)).toEqual({
      kind: 'ambiguous',
      candidates: ['folder/Note.md', 'other/Note.md']
    })
  })

  it('prefers the note in the source folder when filenames match', () => {
    const [link] = parseMarkdown('[[Note]]', 'Source.md').links

    expect(resolveLink(link, 'other/Source.md', index)).toEqual({
      kind: 'ok',
      rel: 'other/Note.md'
    })
  })

  it.each([
    ['[[folder/Note]]', 'folder/Note.md'],
    ['[[Alternate Name]]', 'folder/Note.md'],
    ['[[#Heading]]', 'incoming/Source.md'],
    ['[x](../a/b.md#h)', 'a/b.md'],
    ['[x](b%20c.md)', 'incoming/b c.md']
  ])('resolves %s to %s', (raw, rel) => {
    const [link] = parseMarkdown(raw, 'Source.md').links

    expect(resolveLink(link, 'incoming/Source.md', index)).toEqual({ kind: 'ok', rel })
  })

  it.each(['[[Missing]]', '[x](missing.md)'])('reports %s as missing', (raw) => {
    const [link] = parseMarkdown(raw, 'Source.md').links

    expect(resolveLink(link, 'incoming/Source.md', index)).toEqual({ kind: 'missing' })
  })
})

describe('findSkillTokens', () => {
  it('finds a hyphenated skill ID and returns its character offsets', () => {
    const token = '$game-design-review'
    const prefix = 'Use '

    expect(findSkillTokens(`${prefix}${token} here`)).toEqual([
      { id: 'game-design-review', start: prefix.length, end: prefix.length + token.length }
    ])
  })

  it.each(['$20', 'cost$5', 'cost$review'])('ignores %s', (text) => {
    expect(findSkillTokens(text)).toEqual([])
  })
})

describe('hasGrafToken', () => {
  it.each(['@Graf', '@graf', 'Ask @Graf about this'])('detects the token in %s', (text) => {
    expect(hasGrafToken(text)).toBe(true)
  })

  it('ignores @graf inside an email address', () => {
    expect(hasGrafToken('email@graf.com')).toBe(false)
  })
})
