import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import type { McpServerConfig } from '../src/shared/types'

const servers: McpServerConfig[] = JSON.parse(readFileSync('resources/catalog/mcp.json','utf8'))
describe('Marketplace catalog', () => {
  it('keeps unique IDs and local logo files', () => {
    expect(new Set(servers.map(s=>s.id)).size).toBe(servers.length)
    for (const s of servers) {
      expect(s.id).toMatch(/^[a-z0-9-]+$/)
      expect(['svg','png'].some(ext=>existsSync('src/renderer/src/assets/logos/'+s.logo+'.'+ext)),s.name).toBe(true)
    }
  })
  it('keeps remote bridge commands pinned with one concrete HTTPS destination', () => {
    for(const s of servers.filter(s=>s.args?.[1]?.startsWith('mcp-remote@'))) {
      expect(s.command).toBe('npx')
      expect(s.args).toEqual(['-y',expect.stringMatching(/^mcp-remote@\d+\.\d+\.\d+$/),expect.stringMatching(/^https:\/\/[\w.-]+(\/[\w./~?=+-]*)?$/)])
      expect(new URL(s.args![2]).protocol).toBe('https:')
    }
  })
  it('uses the intended endpoints and bot credentials',()=>{
    const byId = Object.fromEntries(servers.map(s=>[s.id,s]))
    expect(byId.higgsfield.args?.[2]).toBe('https://mcp.higgsfield.ai/mcp')
    expect(byId.meshy.args?.[2]).toBe('https://mcp.meshy.ai/mcp')
    expect(byId.telegram.envKeys).toEqual(['TELEGRAM_BOT_TOKEN'])
    expect(byId.discord.envKeys).toEqual(['DISCORD_TOKEN'])
  })
})

import { collections, selections } from '../src/shared/collections'
describe('Marketplace sections',()=>{
  const groups=collections(servers)
  it('places each server in one subject category',()=>{
    const subjects=[...groups].filter(([title])=>!(title in selections))
    expect(subjects).toHaveLength(17)
    expect(subjects.flatMap(([,items])=>items.map(s=>s.id)).sort()).toEqual(servers.map(s=>s.id).sort())
  })
  it('resolves every featured item and does not repeat rows within sections',()=>{
    for(const [title,ids] of Object.entries(selections))expect(groups.get(title)?.map(s=>s.id)).toEqual(ids)
    for(const [,items] of groups)expect(new Set(items.map(s=>s.id)).size).toBe(items.length)
  })
})
