import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

if (process.platform === 'win32') {
  const net = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319')
  mkdirSync('out/helpers', { recursive: true })
  execFileSync(join(net, 'csc.exe'), [
    '/nologo', '/optimize+', '/platform:x64', '/out:out/helpers/CanvasDesktop.exe',
    ...['UIAutomationClient','UIAutomationTypes','WindowsBase'].map(name=>'/reference:'+join(net,'WPF',name+'.dll')),
    join(process.cwd(),'scripts','CanvasDesktop.cs')
  ], { windowsHide:true, stdio:'inherit' })
}
