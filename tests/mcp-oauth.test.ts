import {test,expect} from 'vitest'
import {readFileSync} from 'node:fs'
import {githubMcp,launchConfig,remoteEndpoint} from '../src/shared/mcp-auth'
import type {McpServerConfig} from '../src/shared/types'

const catalog:McpServerConfig[]=JSON.parse(readFileSync('resources/catalog/mcp.json','utf8'))
const github=catalog.find(c=>c.id==='github')!
test('GitHub OAuth only targets the registered host and path',()=>{
  expect(githubMcp(github)).toBe(true)
  expect(remoteEndpoint(github)).toBeUndefined()
  for(const url of ['https://api.githubcopilot.com.example.org/mcp/','http://api.githubcopilot.com/mcp/','https://api.githubcopilot.com/mcp/?next=other'])
    expect(githubMcp({...github,url})).toBe(false)
})
test('browser bridges use the catalog destination and no stored manual keys',()=>{
  const remotes=catalog.filter(c=>c.args?.[1]?.startsWith('mcp-remote@'))
  expect(remotes.length).toBeGreaterThan(500)
  for(const c of remotes){
    const launch=launchConfig({...c,browserAuth:true,secretKeys:['TOKEN']})
    expect(launch.args?.[2]).toBe(c.args![2])
    expect(launch.secretKeys).toEqual([])
  }
  expect(remoteEndpoint(catalog.find(c=>c.id==='telegram')!)).toBeUndefined()
})
test('custom browser login supports SSE and public IDs, rejects credential URLs',()=>{
  const custom={...github,browserAuth:true,transport:'sse' as const,url:'https://example.org/events',oauthClientId:'public-id'}
  const result=launchConfig(custom)
  expect(result.args).toContain('sse-only')
  expect(result.args).toContain('{"client_id":"public-id"}')
  for(const url of ['http://example.org','https://example.org/?token=test','https://a:b@example.org']){
    expect(()=>launchConfig({...custom,url})).toThrow()
  }
})
