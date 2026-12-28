import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {expect,it,vi} from 'vitest'
import {localMarkdownImage} from '../src/shared/markdown-image'

it.each([undefined,'','http://example.org','HTTPS://example.org','//example.org/pixel',
  '  /\\example.org/pixel','\\\\server\\share','file://server/path','h\ttPs://example.org'])(
  'blocks external or missing Markdown source %s',src=>{
    expect(localMarkdownImage(src)).toBeUndefined()
  })
it.each(['./diagram.png','../diagram.png','/images/a.png','kqimg://a/diagram.png',
  'file:///C:/images/a.png','data:image/png;base64,AAAA','blob:null/id'])(
  'preserves local Markdown source %s',src=>{
    expect(localMarkdownImage(src)).toBe(src)
  })

vi.mock('../src/renderer/src/store',()=>({useStore:{}}))
it('renders local images without rendering a remote img or preload link',async()=>{
  const modulePath='../src/renderer/src/components/Markdown.tsx'
  vi.stubGlobal('React',React)
  try {
    const {Markdown}=await import(modulePath)
    const html=renderToStaticMarkup(React.createElement(Markdown,{text:
      '![Tracking](https://external.example/pixel) ![Hidden](//external.example/image) ![Local](./image.png)'}))
    expect(html).toContain('[Remote image blocked: Tracking]')
    expect(html).toContain('[Remote image blocked: Hidden]')
    expect(html).not.toContain('external.example')
    expect(html).toContain('<img src="./image.png" alt="Local"')
  } finally { vi.unstubAllGlobals() }
})
