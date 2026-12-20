/// <reference lib="webworker" />
// Speech-to-text worker: Whisper (ONNX, quantized) via transformers.js, fully local.
// Model files come from kqmodel:// (downloaded by the main process); the ONNX runtime from ./ort/.
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'

env.allowRemoteModels = false
env.allowLocalModels = true
env.localModelPath = 'kqmodel://m/'
env.useBrowserCache = false
;(env as unknown as { useWasmCache?: boolean }).useWasmCache = false
const ortBase = import.meta.env.DEV ? self.location.origin + '/ort/' : new URL('../ort/', self.location.href).href
const wasm = env.backends.onnx.wasm!
wasm.wasmPaths = { mjs: ortBase + 'ort-wasm-simd-threaded.asyncify.mjs', wasm: ortBase + 'ort-wasm-simd-threaded.asyncify.wasm' }
wasm.numThreads = 1 // no cross-origin isolation in the app window, so no shared-memory threads

let loaded: { model: string; asr: Promise<AutomaticSpeechRecognitionPipeline> } | null = null

function load(model: string): Promise<AutomaticSpeechRecognitionPipeline> {
  if (loaded?.model !== model) {
    const asr = pipeline('automatic-speech-recognition', model, { dtype: 'q8', device: 'wasm' }) as Promise<AutomaticSpeechRecognitionPipeline>
    loaded = { model, asr }
    asr.catch(() => (loaded = null))
  }
  return loaded.asr
}

type Req = { id: number; type: 'warmup'; model: string } | { id: number; type: 'transcribe'; model: string; audio: Float32Array; language: string }

self.onmessage = async (e: MessageEvent<Req>) => {
  const r = e.data
  try {
    const asr = await load(r.model)
    if (r.type === 'warmup') return self.postMessage({ id: r.id, ok: true })
    const out = (await asr(r.audio, {
      language: r.language === 'auto' ? undefined : r.language,
      task: 'transcribe',
      chunk_length_s: 30,
      stride_length_s: 5
    })) as { text: string } | { text: string }[]
    const text = (Array.isArray(out) ? out.map((o) => o.text).join(' ') : out.text).trim()
    self.postMessage({ id: r.id, ok: true, text })
  } catch (err) {
    self.postMessage({ id: r.id, ok: false, error: String((err as Error)?.message ?? err) })
  }
}
