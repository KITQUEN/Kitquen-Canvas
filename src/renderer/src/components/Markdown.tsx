import { useStore } from '../store'
import { memo, useMemo } from 'react'
import {localMarkdownImage} from '@shared/markdown-image'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import hljs from 'highlight.js/lib/common'

// Turn [[target#heading|alias]] into links with a private scheme so clicks can be routed to the graph panel.
function wikify(src: string): string {
  return src.replace(/(?<!`)!?\[\[([^\[\]\n]+?)\]\](?!`)/g, (_m, inner: string) => {
    const [left, alias] = inner.split('|')
    return `[${(alias ?? left).replace(/[[\]]/g, '')}](wikilink:${encodeURIComponent(left.trim())})`
  })
}

export async function openPreview(href:string){
  const st=useStore.getState()
  try{
    const url=await window.kq.invoke<string>('browser:preview',href)
    if(st.project?.id!==useStore.getState().project?.id)return
    useStore.setState({view:'canvas',focus:null})
    window.dispatchEvent(new CustomEvent('kq:open-browser',{detail:{url}}))
  }catch(e){st.toast('Cannot open HTML preview: '+String(e).split('Error: ').pop(),'error')}
}

export const Markdown = memo(function Markdown({
  text,
  onWikiLink,
  onLink,
  wikilinks = true
}: {
  text: string
  onWikiLink?: (target: string) => void
  onLink?: (href: string) => void
  wikilinks?: boolean
}) {
  // YAML frontmatter is shown as a compact property list, not as Markdown.
  const { body, props } = useMemo(() => {
    const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/.exec(text)
    if (!m) return { body: text, props: [] as [string, string][] }
    const props: [string, string][] = []
    for (const line of m[1].split(/\r?\n/)) {
      const kv = /^([\w-]+):\s*(.*)$/.exec(line)
      const item = /^\s+-\s+(.*)$/.exec(line) // block list item ("  - Wand") belongs to the previous key
      if (kv) props.push([kv[1], kv[2].replace(/^\[|\]$/g, '')])
      else if (item && props.length) {
        const last = props[props.length - 1]
        last[1] = last[1] ? `${last[1]}, ${item[1]}` : item[1]
      }
    }
    return { body: text.slice(m[0].length), props }
  }, [text])
  const src = useMemo(() => (wikilinks ? body.split(/(^`{3,}[^\n]*\n[\s\S]*?(?:^`{3,}[ \t]*$|(?![\s\S])))/gm).map((chunk,i)=>i%2 ? chunk : wikify(chunk)).join('') : body), [body, wikilinks])
  return (
    <div className="md selectable-text">
      {props.length > 0 && (
        <dl className="md-props">
          {props.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={(u) => u}
        components={{
          img({ src, alt }) {
            const local = localMarkdownImage(src)
            if (!local) return <span>[Remote image blocked: {alt || src || 'missing source'}]</span>
            return <img src={local} alt={alt ?? ''} />
          },
          pre({node,children}) {
            const code=node?.children[0]
            const raw=code?.type==='element' && code.children[0]?.type==='text' ? code.children[0].value.replace(/\n$/,'') : ''
            const lang=String(code?.type==='element'?code.properties.className:'').replace(/^language-/,'')
            const ext=({python:'py',javascript:'js',typescript:'ts',plaintext:'txt',markdown:'md',powershell:'ps1',bash:'sh'} as Record<string,string>)[lang] || lang || 'txt'
            const name=String(code?.type==='element'?code.data?.meta ?? '':'').match(/file=([\w.-]+)/)?.[1] ?? 'snippet.'+ext
            const action=async(save:boolean)=>{
              try {
                if(save) { if(!await window.kq.invoke('code:save',name,raw)) return }
                else await window.kq.invoke('clipboard:write',raw)
                useStore.getState().toast(save?'File saved':'Code copied')
              } catch(e){useStore.getState().toast(String(e),'error')}
            }
            return <div className="snippet"><div className="row"><span>{name}</span><button className="btn sm ghost" onClick={()=>void action(false)}>Copy code</button><button className="btn sm ghost" onClick={()=>void action(true)}>Save as…</button></div><pre>{children}</pre></div>
          },
          a({ href, children }) {
            if (href?.startsWith('wikilink:'))
              return (
                <a className="wikilink" role="button" tabIndex={0} onClick={() => onWikiLink?.(decodeURIComponent(href.slice(9)))}>
                  {children}
                </a>
              )
            return (
              <a
                href={href}
                onClick={(e) => {
                  e.preventDefault()
                  if(href && !/^(?:https?:|\/\/)/i.test(href) && /\.html?(?:[?#]|$)/i.test(href)){
                    void openPreview(href)
                    return
                  }
                  if (href) onLink ? onLink(href) : /^https?:/i.test(href) && void window.kq.invoke('shell:open-external', href)
                }}
              >
                {children}
              </a>
            )
          },
          code({ className, children }) {
            const lang = /language-(\w+)/.exec(className ?? '')?.[1]
            const raw = String(children)
            if (!lang && !raw.includes('\n')) return <code>{children}</code>
            let html: string
            try {
              html = lang && hljs.getLanguage(lang) ? hljs.highlight(raw, { language: lang }).value : hljs.highlightAuto(raw).value
            } catch {
              return <code>{children}</code>
            }
            return <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} />
          }
        }}
      >
        {src}
      </ReactMarkdown>
    </div>
  )
})
