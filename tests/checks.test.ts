import { describe, expect, it } from 'vitest'
import { actionJSON, dueSlot, parseCheck, website } from '../src/shared/checks'

describe('Daily checks',()=>{
  const job={id:'a',...parseCheck('Hej codziennie od 12 do 14 sprawdzaj ceny na !site:booking.com')!}
  it('parses the site token',()=>expect(job).toMatchObject({start:720,end:840,url:'booking.com',interval:15}))
  it('recognizes a browser request',()=>expect(parseCheck('codziennie od 12 do 14 sprawdzaj ceny na booking przez przeglądarkę')?.url).toBe('booking.com'))
  it('keeps link parameters and the selected interval',()=>expect(parseCheck('daily from 12:30 to 14:15 every 5 minutes !site:https://example.org/a?b=c&d=f')).toMatchObject({start:750,end:855,interval:5,url:'https://example.org/a?b=c&d=f'}))
  it('does not turn a single visit into a schedule',()=>expect(parseCheck('read !site:example.org')).toBeUndefined())
  it('uses local calendar slots and skips repeats',()=>{
    const now=(hour:number,m=0,day=10)=>new Date(2026,1,day,hour,m)
    const lastSlot=dueSlot(job,now(12))
    expect(lastSlot).toBeTruthy()
    expect(dueSlot(job,now(11,59))).toBeUndefined()
    expect(dueSlot({...job,lastSlot},now(12,14))).toBeUndefined()
    expect(dueSlot({...job,lastSlot},now(12,15))).toBeTruthy()
    expect(dueSlot({...job,lastSlot},now(12,0,11))).toBeTruthy()
    expect(dueSlot(job,now(14))).toBeUndefined()
  })
  it('rejects credentials',()=>expect(()=>website('https://user:pw@example.org')).toThrow())
})
describe('Tool requests',()=>{
  const block='```canvas\n{"action":"read","card":"abc"}\n```'
  it('accepts a single trailing action after a progress note',()=>{
    expect(actionJSON(block)?.card).toBe('abc')
    expect(actionJSON('Example: '+block)).toBeUndefined()
    expect(actionJSON('Writing the file now.\n\n'+block)?.card).toBe('abc')
    expect(actionJSON(block+'\n'+block)).toBeUndefined()
    expect(actionJSON(block+'\nAfterword.')).toBeUndefined()
  })
  it('rejects non-string fields',()=>expect(()=>actionJSON(block.replace('"abc"','{}'))).toThrow())
})
