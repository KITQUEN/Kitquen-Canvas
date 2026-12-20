import { app } from 'electron'
import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import { updateSettings } from './store'

const SIZE = { width: 380, height: 46 }
let island: BrowserWindow | null = null

function loadPage(w: BrowserWindow, page: string): void {
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) void w.loadURL(`${process.env.ELECTRON_RENDERER_URL}/${page}`)
  else void w.loadFile(join(__dirname, '../renderer', page))
}

function defaultPosition(owner?: BrowserWindow | null): { x: number; y: number } {
  const wa = (owner ? screen.getDisplayMatching(owner.getBounds()) : screen.getPrimaryDisplay()).workArea
  return { x: Math.round(wa.x + wa.width / 2 - SIZE.width / 2), y: wa.y + 8 }
}

// Keep the overlay on a connected display (monitors can be unplugged while pinned).
function clampToDisplays(p: { x: number; y: number }): { x: number; y: number } {
  const displays = screen.getAllDisplays()
  const inside = displays.some((d) => {
    const a = d.workArea
    return p.x + 40 > a.x && p.x < a.x + a.width - 40 && p.y >= a.y - 4 && p.y < a.y + a.height - 40
  })
  return inside ? p : defaultPosition()
}

export function setIslandPinned(pinned: boolean, preload: string, owner?: BrowserWindow | null): void {
  updateSettings({ islandPinned: pinned })
  if (!pinned) {
    island?.close()
    island = null
    return
  }
  if (island) return
  const pos = defaultPosition(owner)
  island = new BrowserWindow({
    ...SIZE,
    ...pos,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false, // updates never take focus from the app the user is typing in
    show: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: { preload, sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  island.setAlwaysOnTop(true, 'floating')
  island.setVisibleOnAllWorkspaces(true)
  island.webContents.on('will-navigate', event => event.preventDefault())
  island.webContents.on('will-redirect', event => event.preventDefault())
  island.webContents.setWindowOpenHandler(() => ({action:'deny'}))
  loadPage(island, 'island.html')
  const current = island
  current.once('ready-to-show', () => { if (island === current) current.showInactive() })
  current.on('closed', () => { if (island === current) island = null })
}

export function sizeIsland(height:number, width:number):void {
  if(!island) return
  const area=screen.getDisplayMatching(island.getBounds()).workArea
  const [x,y]=island.getPosition()
  const h=Math.min(Math.max(46,Math.ceil(height)),area.height)
  if (process.platform==='win32') {
    const w=Math.min(SIZE.width,Math.ceil(width))
    island.setShape([{x:Math.floor((SIZE.width-w)/2),y:0,width:w,height:h}])
  }
  island.setBounds({x:Math.min(Math.max(x,area.x),area.x+area.width-SIZE.width),y:Math.min(y,area.y+area.height-h),width:SIZE.width,height:h})
}

export function moveIsland(dx: number, dy: number): void {
  if (!island) return
  const [x, y] = island.getPosition()
  island.setPosition(Math.round(x + dx), Math.round(y + dy))
}

export function endIslandDrag(): void {
  if (!island) return
  const [x, y] = island.getPosition()
  const p = clampToDisplays({ x, y })
  if (p.x !== x || p.y !== y) island.setPosition(p.x, p.y)
  updateSettings({ islandBounds: { ...p, displayId: screen.getDisplayNearestPoint(p).id } })
}

export function initIslandDisplayHandling(): void {
  const check = (): void => {
    if (!island) return
    const [x, y] = island.getPosition()
    const p = clampToDisplays({ x, y })
    if (p.x !== x || p.y !== y) {
      island.setPosition(p.x, p.y)
      updateSettings({ islandBounds: p })
    }
  }
  screen.on('display-removed', check)
  screen.on('display-metrics-changed', check)
}

export function islandWindow(): BrowserWindow | null {
  return island
}
