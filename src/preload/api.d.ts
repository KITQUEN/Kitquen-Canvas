export interface KqApi {
  invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T>
  on(channel: string, cb: (...args: any[]) => void): () => void
  pathForFile(f: File): string
}
declare global {
  interface Window {
    kq: KqApi
  }
}
export {}
