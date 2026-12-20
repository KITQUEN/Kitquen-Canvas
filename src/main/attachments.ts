import { protocol, net } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ImageAttachment } from '@shared/types'
import { dataDir } from './store'

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }
const MAX = 20 * 1024 * 1024
const SAFE = /^[0-9a-f-]{36}\.(png|jpg|gif|webp)$/

export const attachDir = (): string => dataDir('attachments')
export const attachPath = (a: ImageAttachment): string => join(attachDir(), a.file)

export function saveImage(name: string, mime: string, bytes: Uint8Array): ImageAttachment {
  const ext = EXT[mime]
  if (!ext) throw new Error(`Unsupported image type: ${mime || 'unknown'}. Use PNG, JPEG, GIF or WebP.`)
  if (bytes.byteLength > MAX) throw new Error(`Image is too large (${Math.round(bytes.byteLength / 1048576)} MB, limit 20 MB).`)
  const id = randomUUID()
  mkdirSync(attachDir(), { recursive: true })
  const file = `${id}.${ext}`
  writeFileSync(join(attachDir(), file), bytes)
  return { id, name: name.slice(0, 120) || file, mime, size: bytes.byteLength, file }
}

export function imageBase64(a: ImageAttachment): string | null {
  const p = attachPath(a)
  return SAFE.test(a.file) && existsSync(p) ? readFileSync(p).toString('base64') : null
}

export function imageScheme(): Electron.CustomScheme {
  return { scheme: 'kqimg', privileges: { standard: true, secure: true, supportFetchAPI: true } }
}

// Serves only files from attachments/ whose names we generated.
export function handleImageScheme(): void {
  protocol.handle('kqimg', (req) => {
    const file = decodeURIComponent(new URL(req.url).pathname.replace(/^\//, ''))
    if (!SAFE.test(file)) return new Response('Not found', { status: 404 })
    return net.fetch(pathToFileURL(join(attachDir(), file)).toString())
  })
}
