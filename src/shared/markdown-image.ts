// Treat Windows network paths and mixed slashes as remote, too.
export function localMarkdownImage(src?:string):string | undefined {
  const url = src?.replace(/[\t\r\n]/g, '').trim()
  if (!url) return
  if (/^(?:kqimg:\/\/a\/|blob:|data:image\/|file:\/\/\/(?![\\/]))/i.test(url)) return url
  if (!/^(?:[\\/]{2}|[a-z][a-z0-9+.-]*:)/i.test(url)) return url
}
