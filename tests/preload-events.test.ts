import {expect, test, vi} from 'vitest'
import type {KqApi} from '../src/preload'
import {readFileSync, readdirSync} from 'node:fs'
import {join} from 'node:path'

const bridge=vi.hoisted(()=>({on:vi.fn(),removeListener:vi.fn(),api:undefined as KqApi|undefined}))
vi.mock('electron',()=>({
  contextBridge:{exposeInMainWorld:(_:string,api:KqApi)=>{bridge.api=api}},
  ipcRenderer:bridge,
  webUtils:{}
}))
import '../src/preload'

test('Marketplace can receive and unsubscribe from GitHub device codes',()=>{
  const receive=vi.fn()
  const off=bridge.api!.on('github:code',receive)
  const [event,listener]=bridge.on.mock.calls.at(-1)!
  listener({},'TEST-CODE')
  expect(receive).toHaveBeenCalledWith('TEST-CODE')
  off()
  expect(bridge.removeListener).toHaveBeenCalledWith(event,listener)
  expect(()=>bridge.api!.on('unknown:event',receive)).toThrow('Event not allowed')
})

test('renderer subscriptions use permitted preload channels',()=>{
  const root='src/renderer/src'
  const channels=new Set<string>()
  for(const name of readdirSync(root,{recursive:true,encoding:'utf8'})){
    if(!/\.tsx?$/.test(name))continue
    for(const m of readFileSync(join(root,name),'utf8').matchAll(/\bkq\.on\(\s*['"]([^'"]+)['"]/g))channels.add(m[1])
  }
  expect(channels.has('github:code')).toBe(true)
  for(const channel of channels)bridge.api!.on(channel,vi.fn())()
})
