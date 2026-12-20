import { kq, useStore } from './store'

export async function importVault(path?: string): Promise<void> {
  const st = useStore.getState()
  const p = st.project
  if (!p) return
  const dir = path ?? (await kq.invoke<string | null>('dialog:pick-folder', 'Import Markdown Folder'))
  if (!dir) return
  if (p.vaults.some((v) => v.toLowerCase() === dir.toLowerCase())) return st.toast('That folder is already connected')
  const vaults = [...p.vaults, dir]
  useStore.setState({ project: { ...p, vaults } })
  await kq.invoke('project:set-vaults', vaults)
  st.toast('Indexing notes from ' + dir.split(/[\\/]/).pop() + ' — the Graf tab is now available')
}

export function removeVault(dir: string): void {
  const p = useStore.getState().project
  if (!p) return
  const vaults = p.vaults.filter((v) => v !== dir)
  useStore.setState({ project: { ...p, vaults }, view: vaults.length ? useStore.getState().view : 'canvas' })
  void kq.invoke('project:set-vaults', vaults)
}
