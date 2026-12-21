import {afterAll,expect,test} from 'vitest'
import {mkdtempSync,writeFileSync,mkdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {previewLink,previewFile} from '../src/main/preview'

const dir=mkdtempSync(join(process.cwd(),'out','preview-test-'))
const project={root:join(dir,'project'),id:'abc'}
const page=join(project.root,'Game 1','index.html')
mkdirSync(join(project.root,'Game 1'),{recursive:true})
writeFileSync(page,'<title>Demo</title>')
writeFileSync(join(dir,'outside.html'),'outside')
afterAll(()=>rmSync(dir,{recursive:true,force:true}))

test('relative, absolute and file links use the same local game origin',async()=>{
  for(const path of ['Game%201/index.html',page,pathToFileURL(page).href]){
    expect(await previewLink(project,path+'?level=2#play')).toBe('kqpreview://abc/Game%201/index.html?level=2#play')
  }
})
test('outside files, secrets and remote paths cannot be previewed',async()=>{
  for(const name of ['../outside.html','%2E%2E/outside.html','file://other/share/index.html','//other/index.html','app.js'])
    await expect(previewLink(project,name)).rejects.toThrow()
  for(const name of ['.env','.git/config.json','../outside.html','app.exe'])
    await expect(previewFile(project.root,name)).rejects.toThrow()
})
