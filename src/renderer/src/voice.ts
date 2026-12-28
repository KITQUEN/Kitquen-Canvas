// Voice input: microphone capture (16 kHz mono) and local transcription in a worker.
import { useEffect, useState } from 'react'
import type { VoiceModelId, VoiceModelState } from '@shared/types'
import { kq, useStore } from './store'

let worker: Worker | null = null
let seq = 0
const waiting = new Map<number, { resolve: (t: string) => void; reject: (e: Error) => void }>()

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./voice.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; text?: string; error?: string }>) => {
      const w = waiting.get(e.data.id)
      if (!w) return
      waiting.delete(e.data.id)
      if (e.data.ok) w.resolve(e.data.text ?? '')
      else w.reject(new Error(e.data.error ?? 'Transcription failed'))
    }
    worker.onerror = (e) => {
      for (const w of waiting.values()) w.reject(new Error(e.message || 'Voice worker crashed'))
      waiting.clear()
      worker = null
    }
  }
  return worker
}

function call(msg: Record<string, unknown>, transfer: Transferable[] = []): Promise<string> {
  const id = ++seq
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    getWorker().postMessage({ ...msg, id }, transfer)
  })
}

export function voiceSettings(): { model: VoiceModelId; language: string } {
  return useStore.getState().settings?.voice ?? { model: 'base', language: 'auto' }
}

export const warmupVoice = (model: VoiceModelId): Promise<string> => call({ type: 'warmup', model: 'whisper-' + model })

export function transcribe(audio: Float32Array, model: VoiceModelId, language: string): Promise<string> {
  return call({ type: 'transcribe', model: 'whisper-' + model, audio, language }, [audio.buffer])
}

// Records until stop() is called, then returns 16 kHz mono samples.
export interface Recording {
  stop(): Promise<Float32Array>
  cancel(): void
  level(): number // 0..1, for the live meter
}

export async function startRecording(sampleRate=16000): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
  let context:AudioContext|undefined
  try {
  const rec = new MediaRecorder(stream)
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  const meterCtx = context = new AudioContext()
  const analyser = meterCtx.createAnalyser()
  analyser.fftSize = 512
  meterCtx.createMediaStreamSource(stream).connect(analyser)
  const buf = new Uint8Array(analyser.fftSize)
  const done = new Promise<Blob>((res) => (rec.onstop = () => res(new Blob(chunks, { type: rec.mimeType }))))
  rec.start(250)
  const release = (): void => {
    stream.getTracks().forEach((t) => t.stop())
    void meterCtx.close()
  }
  return {
    level() {
      analyser.getByteTimeDomainData(buf)
      let peak = 0
      for (const v of buf) peak = Math.max(peak, Math.abs(v - 128))
      return Math.min(1, peak / 64)
    },
    cancel() {
      if (rec.state !== 'inactive') rec.stop()
      release()
    },
    async stop() {
      if (rec.state !== 'inactive') rec.stop()
      const blob = await done
      release()
      const ctx = new AudioContext({ sampleRate })
      try {
        const audio = await ctx.decodeAudioData(await blob.arrayBuffer())
        const mono = new Float32Array(audio.length)
        for (let c = 0; c < audio.numberOfChannels; c++) {
          const d = audio.getChannelData(c)
          for (let i = 0; i < d.length; i++) mono[i] += d[i] / audio.numberOfChannels
        }
        return mono
      } finally {
        void ctx.close()
      }
    }
  }
  } catch(e){stream.getTracks().forEach(t=>t.stop());void context?.close();throw e}
}

// Live download / install state of all voice models.
export function useVoiceStates(): VoiceModelState[] {
  const [states, setStates] = useState<VoiceModelState[]>([])
  useEffect(() => {
    void kq.invoke<VoiceModelState[]>('voice:states').then(setStates)
    return kq.on('voice:state', (st: VoiceModelState) => setStates((xs) => (xs.some((x) => x.id === st.id) ? xs.map((x) => (x.id === st.id ? st : x)) : [...xs, st])))
  }, [])
  return states
}

export const VOICE_MODEL_INFO: Record<VoiceModelId, { label: string; mb: number; note: string }> = {
  tiny: { label: 'Tiny', mb: 43, note: 'Fastest, rough on accents' },
  base: { label: 'Base', mb: 79, note: 'Good balance (recommended)' },
  small: { label: 'Small', mb: 252, note: 'Most accurate, slower' }
}

export const VOICE_LANGUAGES: [string, string][] = [
  ['auto', 'Detect automatically'],
  ['pl', 'Polish'],
  ['en', 'English'],
  ['de', 'German'],
  ['uk', 'Ukrainian'],
  ['es', 'Spanish'],
  ['fr', 'French']
]

export function fmtBytes(n: number): string {
  return n >= 1048576 ? `${(n / 1048576).toFixed(n >= 104857600 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`
}
