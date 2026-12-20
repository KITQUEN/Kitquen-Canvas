// Renders the KITQUEN cursor set and the app icon from SVG using Electron's Chromium.
// Run with:  npx electron scripts/make-assets.mjs
// Outputs:
//   src/renderer/src/assets/cursors/<name>@1x.png (32 px), @1.5x (48 px), @2x (64 px)
//   resources/icon.png (512 px) and resources/icon.ico (16–256 px)
import { app, BrowserWindow } from 'electron'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const curDir = join(root, 'src/renderer/src/assets/cursors')
const resDir = join(root, 'resources')
mkdirSync(curDir, { recursive: true })
mkdirSync(resDir, { recursive: true })

// Graphite body, warm off-white outline, amber accent. All drawn on a 32×32 grid.
const INK = '#1c1d22'
const EDGE = '#f4f1ea'
const AMBER = '#f2a93b'
const wrap = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><g stroke-linejoin="round" stroke-linecap="round">${body}</g></svg>`
// Draw every shape twice: a wide light halo, then the dark body — legible on dark canvas and light web pages.
const shape = (d, extra = '') => `<path d="${d}" fill="${INK}" stroke="${EDGE}" stroke-width="2.4" paint-order="stroke" ${extra}/>`

const arrow = 'M4 3 L4 24.5 L9.6 19.4 L13.2 27.4 L17 25.8 L13.5 18 L20.8 18 Z'
const doubleArrow = 'M3 16 L9 10 L9 13.6 L23 13.6 L23 10 L29 16 L23 22 L23 18.4 L9 18.4 L9 22 Z'

const cursors = {
  pointer: wrap(shape(arrow) + `<circle cx="7.6" cy="15.2" r="1.7" fill="${AMBER}"/>`),
  click: wrap(
    shape(
      // pointing hand: index finger up, three folded fingers, thumb
      'M11 4.6 C11 3.2 14 3.2 14 4.6 L14 13 L14.4 13 C14.4 11.6 17.2 11.6 17.2 13 L17.6 13.2 C17.6 11.9 20.4 11.9 20.4 13.4 L20.8 13.8 C20.8 12.6 23.6 12.6 23.6 14.2 L23.6 21 C23.6 25 21 28 17 28 L15 28 C12.4 28 11 26.8 9.6 25 L6.2 20.4 C5.2 19 6.8 17.4 8.2 18.4 L11 20.6 Z'
    ) + `<circle cx="12.5" cy="6" r="1.2" fill="${AMBER}"/>`
  ),
  text: wrap(
    `<path d="M11 6 C13.5 6 15 6.6 16 8 C17 6.6 18.5 6 21 6 M16 8 L16 24 M11 26 C13.5 26 15 25.4 16 24 C17 25.4 18.5 26 21 26 M13 16 L19 16" fill="none" stroke="${EDGE}" stroke-width="4.4"/>` +
      `<path d="M11 6 C13.5 6 15 6.6 16 8 C17 6.6 18.5 6 21 6 M16 8 L16 24 M11 26 C13.5 26 15 25.4 16 24 C17 25.4 18.5 26 21 26 M13 16 L19 16" fill="none" stroke="${INK}" stroke-width="1.8"/>`
  ),
  grab: wrap(
    shape(
      'M9 15 L9 8.4 C9 7 11.6 7 11.6 8.4 L11.6 14 L12 6.2 C12 4.8 14.8 4.8 14.8 6.2 L14.8 14 L15.2 5.6 C15.2 4.2 18 4.2 18 5.6 L18 14 L18.4 7.2 C18.4 5.8 21.2 5.8 21.2 7.2 L21.2 15 L22.2 12.4 C22.8 11 25.2 11.6 24.8 13.2 L23 20.6 C22 25 19.6 27.6 15.6 27.6 C11.8 27.6 9 25 9 21 Z'
    ) + `<circle cx="16.4" cy="21" r="1.3" fill="${AMBER}"/>`
  ),
  grabbing: wrap(
    shape(
      'M9 16 C9 13.6 10.2 12.6 11.6 12.6 C12.4 11.4 14.2 11.4 14.8 12.4 C15.6 11.2 17.4 11.2 18 12.4 C18.8 11.4 20.6 11.6 21.2 12.8 C22.6 12.4 24.2 13.4 23.8 15.4 L23 20.6 C22 25 19.6 27.4 15.6 27.4 C11.8 27.4 9 25 9 21 Z'
    ) +
      `<path d="M12 14.4 L12 16.4 M15 14 L15 16.2 M18 14 L18 16.2 M21 14.6 L21 16.6" stroke="${EDGE}" stroke-width="1.1" opacity="0.7"/><circle cx="16.4" cy="21.4" r="1.3" fill="${AMBER}"/>`
  ),
  'resize-ew': wrap(shape(doubleArrow)),
  'resize-ns': wrap(shape(doubleArrow, 'transform="rotate(90 16 16)"')),
  'resize-nwse': wrap(shape(doubleArrow, 'transform="rotate(45 16 16)"')),
  'resize-nesw': wrap(shape(doubleArrow, 'transform="rotate(-45 16 16)"')),
  connect: wrap(
    `<path d="M16 3 L16 12 M16 20 L16 29 M3 16 L12 16 M20 16 L29 16" stroke="${EDGE}" stroke-width="4.2"/>` +
      `<path d="M16 3 L16 12 M16 20 L16 29 M3 16 L12 16 M20 16 L29 16" stroke="${INK}" stroke-width="1.8"/>` +
      `<circle cx="16" cy="16" r="3.4" fill="none" stroke="${INK}" stroke-width="3.6"/><circle cx="16" cy="16" r="3.4" fill="none" stroke="${AMBER}" stroke-width="1.8"/>`
  )
}

const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffc266"/><stop offset="1" stop-color="#e8902a"/></linearGradient>
<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#25262c"/><stop offset="1" stop-color="#16171a"/></linearGradient></defs>
<rect x="1" y="1" width="30" height="30" rx="8" fill="url(#bg)" stroke="#3a3d46" stroke-width="0.6"/>
<rect x="7" y="7" width="5" height="18" rx="2" fill="#ecebe7"/>
<path d="M13.5 16 L21.5 8.5" stroke="url(#g)" stroke-width="3.2" stroke-linecap="round"/>
<path d="M13.5 16 L21.5 23.5" stroke="#ecebe7" stroke-width="3.2" stroke-linecap="round"/>
<circle cx="22.5" cy="8" r="3" fill="url(#g)"/></svg>`

async function render(win, svg, size) {
  const js = `(async () => {
    const img = new Image();
    img.src = 'data:image/svg+xml;base64,' + btoa(${JSON.stringify(svg)});
    await img.decode();
    const c = document.createElement('canvas'); c.width = c.height = ${size};
    const ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, ${size}, ${size});
    return c.toDataURL('image/png');
  })()`
  const url = await win.webContents.executeJavaScript(js)
  return Buffer.from(url.split(',')[1], 'base64')
}

function ico(pngs) {
  // ICO container with embedded PNG images (supported since Windows Vista).
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(pngs.length, 4)
  const dir = Buffer.alloc(16 * pngs.length)
  let offset = 6 + dir.length
  pngs.forEach(({ size, data }, i) => {
    const o = i * 16
    dir.writeUInt8(size >= 256 ? 0 : size, o)
    dir.writeUInt8(size >= 256 ? 0 : size, o + 1)
    dir.writeUInt8(0, o + 2)
    dir.writeUInt8(0, o + 3)
    dir.writeUInt16LE(1, o + 4)
    dir.writeUInt16LE(32, o + 6)
    dir.writeUInt32LE(data.length, o + 8)
    dir.writeUInt32LE(offset, o + 12)
    offset += data.length
  })
  return Buffer.concat([header, dir, ...pngs.map((p) => p.data)])
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } })
  await win.loadURL('data:text/html,<html><body></body></html>')
  for (const [name, svg] of Object.entries(cursors)) {
    for (const [suffix, size] of [['@1x', 32], ['@1.5x', 48], ['@2x', 64]]) writeFileSync(join(curDir, `${name}${suffix}.png`), await render(win, svg, size))
  }
  writeFileSync(join(resDir, 'icon.png'), await render(win, icon, 512))
  const sizes = [16, 24, 32, 48, 64, 128, 256]
  const pngs = []
  for (const size of sizes) pngs.push({ size, data: await render(win, icon, size) })
  writeFileSync(join(resDir, 'icon.ico'), ico(pngs))
  console.log('cursors + icon written')
  app.quit()
})
