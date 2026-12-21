import {test,expect,vi,afterEach} from 'vitest'
import {githubLogin,cancelLogin} from '../src/main/github-login'
const {save,open}=vi.hoisted(()=>({save:vi.fn(),open:vi.fn()}))
vi.mock('electron',()=>({shell:{openExternal:open}}))
vi.mock('../src/main/apps',()=>({connect:save}))
vi.mock('node:timers/promises',()=>({setTimeout:async()=>undefined}))
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.clearAllMocks()})

test('device flow presents only the user code and handles pending authorization',async()=>{
  vi.stubEnv('KITQUEN_GITHUB_CLIENT_ID','')
  const notify=vi.fn()
  const request=vi.fn()
    .mockResolvedValueOnce(Response.json({device_code:'device',user_code:'TEST-CODE'}))
    .mockResolvedValueOnce(Response.json({error:'authorization_pending'}))
    .mockResolvedValueOnce(Response.json({access_token:'mock-token'}))
  vi.stubGlobal('fetch',request)
  await githubLogin(notify,'test-client-id')
  expect(notify).toHaveBeenCalledWith('TEST-CODE')
  expect(open).toHaveBeenCalledWith('https://github.com/login/device')
  expect(save).toHaveBeenCalledWith('github','mock-token')
  expect(request).toHaveBeenCalledTimes(3)
})
test('cancelled sign-in cannot save a late grant',async()=>{
  vi.stubEnv('KITQUEN_GITHUB_CLIENT_ID','test-client-id')
  vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(Response.json({device_code:'device',user_code:'TEST-CODE'}))
    .mockImplementationOnce(async()=>{cancelLogin();return Response.json({access_token:'mock-token'})}))
  await expect(githubLogin(()=>{},'')).rejects.toThrow()
  expect(save).not.toHaveBeenCalled()
})
