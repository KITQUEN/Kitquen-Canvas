import { describe, expect, it } from 'vitest'
import { formatContext, retrieve } from '../src/shared/retrieval'
import type { Chunk } from '../src/shared/retrieval'

function makeChunk(title: string, fields: Partial<Chunk> = {}): Chunk {
  const rel = `${title}.md`
  return {
    path: `/vault/${rel}`,
    rel,
    title,
    aliases: [],
    text: '',
    links: [],
    ...fields
  }
}

describe('retrieve', () => {
  it('matches Polish "progresją" to the title "Progression"', () => {
    const progression = makeChunk('Progression', { text: 'Players unlock new tiers.' })
    const crafting = makeChunk('Crafting', { text: 'Materials can be combined.' })

    const results = retrieve('Jak działa system z progresją?', [crafting, progression], { maxChars: 1000 })

    expect(results.map(({ chunk }) => chunk.rel)).toEqual([progression.rel])
  })

  it('matches Polish "różdżek" to the alias "Różdżki"', () => {
    const wands = makeChunk('Wands', { aliases: ['Różdżki'], text: 'Tools cast spells.' })
    const crafting = makeChunk('Crafting', { text: 'Materials can be combined.' })

    const results = retrieve('Jak używać różdżek?', [crafting, wands], { maxChars: 1000 })

    expect(results.map(({ chunk }) => chunk.rel)).toEqual([wands.rel])
  })

  it('adds a linked note with a reason naming the matching note', () => {
    const rewards = makeChunk('Rewards', { text: 'A new chest appears at each milestone.' })
    const progression = makeChunk('Progression', {
      text: 'Players unlock new tiers.',
      links: [rewards.path]
    })
    const crafting = makeChunk('Crafting', { text: 'Materials can be combined.' })

    const results = retrieve('progression', [rewards, crafting, progression], { maxChars: 1000 })

    expect(results.map(({ chunk }) => chunk.rel)).toEqual([progression.rel, rewards.rel])
    expect(results.find(({ chunk }) => chunk.path === rewards.path)?.reason).toMatch(
      /^linked with .*Progression/
    )
  })

  it('omits a second match when the two chunks exceed maxChars together', () => {
    const first = makeChunk('Progression Alpha', { text: 'a'.repeat(65) })
    const second = makeChunk('Progression Beta', { text: 'b'.repeat(65) })
    const maxChars = 140

    const results = retrieve('progression', [second, first], { maxChars })

    expect(results.map(({ chunk }) => chunk.rel)).toEqual([first.rel])
    expect(results[0].chunk.text).toBe(first.text)
    expect(formatContext(results).length).toBeLessThanOrEqual(maxChars)
  })

  it('keeps an oversized first match within a small maxChars budget', () => {
    const progression = makeChunk('Progression', {
      heading: 'Milestones',
      text: 'Players unlock new tiers. '.repeat(30)
    })
    const maxChars = 120

    const results = retrieve('progression', [progression], { maxChars })

    expect(results).toHaveLength(1)
    expect(formatContext(results).length).toBeLessThanOrEqual(maxChars)
  })

  it('returns no results for an unrelated question', () => {
    const wands = makeChunk('Wands', { aliases: ['Różdżki'], text: 'Tools cast spells.' })
    const progression = makeChunk('Progression', { links: [wands.path] })

    expect(retrieve('How do penguins swim?', [progression, wands], { maxChars: 1000 })).toEqual([])
  })
})
