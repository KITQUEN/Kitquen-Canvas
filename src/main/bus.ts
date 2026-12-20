import { BrowserWindow, session } from 'electron'
import { EventEmitter } from 'node:events'
import type { IslandEvent } from '@shared/types'

// Broadcast an event to every renderer window (main window + island overlay).
export function broadcast(channel: string, ...args: unknown[]): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed() && w.webContents.session === session.defaultSession) w.webContents.send(channel, ...args)
  }
}

// Shared activity feed for Kitquen Island: agents, Ollama, indexing and MCP all report here.
class ActivityFeed extends EventEmitter {
  private events = new Map<string, IslandEvent>()

  upsert(e: Omit<IslandEvent, 'updatedAt'>): void {
    this.events.set(e.id, { ...e, updatedAt: Date.now() })
    this.publish()
  }

  remove(id: string): void {
    if (this.events.delete(id)) this.publish()
  }

  list(): IslandEvent[] {
    return [...this.events.values()].sort((a, b) => b.priority - a.priority || b.updatedAt - a.updatedAt)
  }

  private publish(): void {
    const list = this.list()
    this.emit('change', list)
    broadcast('island:events', list)
  }
}

export const activity = new ActivityFeed()
