import type { DailyCheck } from './types'

export function website(input: string): string {
  const clean = input.trim().replace(/^!site:/i,'')
  const u = new URL(/^https?:\/\//i.test(clean) ? clean : 'https://' + clean)
  if (u.username || u.password || !/^https?:$/.test(u.protocol) || /[^\w.-]/.test(u.hostname))
    throw new Error('Use an HTTP(S) URL without credentials.')
  return u.href
}

// Only a directly submitted message may force a first observation.
export function firstAction(text:string, web=false, screen=false):Record<string,string>|undefined {
  const site=/(?:^|\s)!site:(\S+)/i.exec(text)?.[1]?.replace(/[.,!?)]*$/,'')
  if(site) return {action:'browse',url:site}
  if(screen || /^!screen(?:\s|$)/i.test(text.trim())) return {action:'desktop_read'}
  const search=/^(?:!search(?:\s*:\s*|\s+)|(?:wyszukaj|poszukaj|znajd\u017a|sprawd\u017a)\s+(?:w internecie|w sieci|online)\s*[:,]?\s*|search the web for\s+)(.+)$/i.exec(text.trim())
  if(search || web) return {action:'search',query:(search?.[1] ?? text).trim()}
}

export function parseCheck(text: string): Omit<DailyCheck,'id'> | undefined {
  const time = /(?:codziennie|daily|every day)\s+(?:od|from)\s*(\d{1,2})(?::(\d\d))?\s*(?:do|to|-)\s*(\d{1,2})(?::(\d\d))?/i.exec(text)
  if (!time) return
  const domain = /!site:([^\s]+)|\b((?:https?:\/\/)?[\w-]+(?:\.[\w-]+)+(?:\/\S*)?)/i.exec(text)
  const url = domain?.[1] || domain?.[2] || (/\bbooking\b/i.test(text) ? 'booking.com' : '')
  const interval = Number(/(?:co|every)\s+(\d+)\s*min/i.exec(text)?.[1] ?? 15)
  if (Number(time[2] ?? 0)>59 || Number(time[4] ?? 0)>59) throw new Error('Invalid minutes')
  return { task:text, start:+time[1]*60+Number(time[2] ?? 0), end:+time[3]*60+Number(time[4] ?? 0), interval, url:url.replace(/[.,!?)]*$/,'') }
}

export function dueSlot(job: DailyCheck, now: Date): string | undefined {
  const minute = now.getHours()*60+now.getMinutes()
  if (minute < job.start || minute >= job.end) return
  const slot = now.toDateString() + '/' + Math.floor((minute-job.start)/job.interval)
  return slot === job.lastSlot ? undefined : slot
}

// Accept a single Canvas block at the end, optionally preceded by plain prose.
export function actionBlock(text: string): string | undefined {
  const match = /(?:^|\r?\n)[ \t]*\x60{3}canvas[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*\x60{3}[ \t]*\s*$/.exec(text)
  if (!match) return
  const prefix = text.slice(0,match.index)
  if (/(?:\x60{3}|~{3})/.test(prefix) || /(?:^|\r?\n)[ \t]*\x60{3}/.test(match[1])) return
  return match[1]
}

export function actionJSON(text: string): Record<string,string> | undefined {
  const block = actionBlock(text)
  if (block === undefined) return
  const value = JSON.parse(block)
  const keys = ['desktop_click','desktop_scroll'].includes(value?.action) ? ['x','y'] :
    ['web_click','web_fill'].includes(value?.action) ? ['id'] : []
  for (const key of keys) if (Number.isSafeInteger(value[key])) value[key]=String(value[key])
  if (!value || typeof value.action !== 'string' || Object.values(value).some(v => typeof v !== 'string'))
    throw new Error('Invalid Canvas action')
  return value
}
