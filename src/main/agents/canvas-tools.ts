import type { AgentSession } from '@shared/types'
import { desktopStatus } from '../desktop'
import type { OllamaTool } from './ollama'

// Native function calls and text-only models use the same permission gate and
// continuation code. Only actions advertised for this session can be mapped.
export function canvasFunctions(s:AgentSession) {
  const functions = new Map<string,OllamaTool>()
  function add(action:string,description:string,fields:Record<string,string>={}) {
    const name='canvas_'+action
    functions.set(name,{type:'function',function:{name,description,parameters:{
      type:'object',additionalProperties:false,required:Object.keys(fields),
      properties:Object.fromEntries(Object.entries(fields).map(([field,desc])=>[field,{type:'string',description:desc}]))
    }}})
  }
  add('search','Search the live public web for up-to-date information.',{query:'Short public search query',reason:'Why you need internet access'})
  add('browse','Open and read an HTTP or HTTPS web page.',{url:'Full web URL',reason:'Why this page is needed'})
  add('web_read','Read the current web page and its control IDs.')
  add('web_scroll','Scroll the open web page.',{direction:'up or down'})
  add('web_back','Return to the previous web page.')
  if(s.permissionMode!=='plan') {
    add('web_click','Click a link or button in the current page.',{id:'Control ID from the last observation'})
    add('web_fill','Replace a web text field.',{id:'Control ID',text:'Non-sensitive text'})
  }
  const target=desktopStatus(s.id)
  if(!target)add('desktop_read','Ask the user to share one window or monitor for a single observation.',{reason:'Why the screen is needed, in the user language'})
  if(target) {
    add('desktop_read','Observe the shared Windows window or display.')
    if(!target.screen && s.permissionMode!=='plan') {
      const point={x:'0 to 999, relative to window width',y:'0 to 999, relative to window height'}
      add('desktop_click','Click inside the shared window.',point)
      add('desktop_scroll','Scroll inside the shared window.',{...point,direction:'up or down'})
      add('desktop_key','Press one navigation key.',{key:'Enter, Tab, Escape, Up, Down, Left or Right'})
      add('desktop_fill','Replace the focused editable field.',{text:'Non-sensitive text'})
    }
  }
  return functions
}
