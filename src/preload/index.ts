import { contextBridge, ipcRenderer, webUtils } from 'electron'

const EVENTS = new Set([
  'file:changed', 'tree:changed', 'pty:data', 'pty:exit', 'agent:session', 'agent:delta', 'vault:graph', 'vault:progress', 'vault:error',
  'browser:state', 'browser:favicon', 'browser:error', 'browser:open-request', 'mcp:status', 'island:events', 'island:navigate', 'app:flush',
  'flow:event', 'voice:state', 'room:update', 'room:memory', 'github:code', 'access:request', 'access:done', 'island:pinned', 'tool:cursor', 'tool:append'
])

const api = {
  invoke: <T = unknown>(channel: string, ...args: unknown[]): Promise<T> => ipcRenderer.invoke('kq', channel, ...args) as Promise<T>,
  on: (channel: string, cb: (...args: any[]) => void): (() => void) => {
    if (!EVENTS.has(channel)) throw new Error('Event not allowed: ' + channel)
    const fn = (_e: unknown, ...args: unknown[]): void => cb(...args)
    ipcRenderer.on(channel, fn)
    return () => ipcRenderer.removeListener(channel, fn)
  },
  pathForFile: (f: File): string => webUtils.getPathForFile(f)
}

contextBridge.exposeInMainWorld('kq', api)
export type KqApi = typeof api
