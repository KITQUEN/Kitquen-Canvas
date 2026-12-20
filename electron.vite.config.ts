import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

// The ONNX Runtime WASM files used by local voice input. Served at /ort/ in dev and emitted to ort/ in the build,
// so speech recognition never reaches out to a CDN.
const ORT_FILES = ['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm']
function ortAssets(): Plugin {
  const src = (f: string): string => resolve('node_modules/onnxruntime-web/dist', f)
  return {
    name: 'kq-ort-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const f = req.url?.split('?')[0].replace(/^\/ort\//, '')
        if (!req.url?.startsWith('/ort/') || !f || !ORT_FILES.includes(f)) return next()
        res.setHeader('Content-Type', f.endsWith('.wasm') ? 'application/wasm' : 'text/javascript')
        res.end(readFileSync(src(f)))
      })
    },
    generateBundle() {
      for (const f of ORT_FILES) this.emitFile({ type: 'asset', fileName: 'ort/' + f, source: readFileSync(src(f)) })
    }
  }
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: { '@shared': resolve('src/shared') } },
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/main/index.ts'),
          indexer: resolve('src/main/vault/indexer.worker.ts')
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: { '@shared': resolve('src/shared') } },
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].js' } } }
  },
  renderer: {
    root: 'src/renderer',
    resolve: { alias: { '@shared': resolve('src/shared'), '@': resolve('src/renderer/src') } },
    plugins: [react(), ortAssets()],
    worker: { format: 'es' },
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
          island: resolve('src/renderer/island.html')
        }
      }
    }
  }
})
