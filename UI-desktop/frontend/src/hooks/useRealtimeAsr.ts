import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

const TARGET_SAMPLE_RATE = 16000;
const FRAME_SAMPLES = 1600; // 100ms @ 16kHz => 3200 bytes PCM16LE

const arrayBufferToBase64 = (buffer: ArrayBuffer) => {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
};

const floatToInt16 = (sample: number) => {
  const s = Math.max(-1, Math.min(1, sample));
  return Math.round(s * 32767);
};

class Pcm16kChunker {
  private ratio: number;
  private inputBuf = new Float32Array(0);
  private inputPos = 0;

  private out: number[] = [];
  private outRead = 0;

  constructor(inputSampleRate: number) {
    this.ratio = inputSampleRate / TARGET_SAMPLE_RATE;
  }

  push(chunk: Float32Array): string[] {
    const merged = new Float32Array(this.inputBuf.length + chunk.length);
    merged.set(this.inputBuf);
    merged.set(chunk, this.inputBuf.length);
    this.inputBuf = merged;

    while (this.inputPos + 1 < this.inputBuf.length) {
      const idx = Math.floor(this.inputPos);
      const frac = this.inputPos - idx;
      const s0 = this.inputBuf[idx] ?? 0;
      const s1 = this.inputBuf[idx + 1] ?? 0;
      const s = s0 + (s1 - s0) * frac;
      this.out.push(floatToInt16(s));
      this.inputPos += this.ratio;
    }

    const drop = Math.floor(this.inputPos);
    if (drop > 0) {
      this.inputBuf = this.inputBuf.slice(drop);
      this.inputPos -= drop;
    }

    const frames: string[] = [];
    while (this.out.length - this.outRead >= FRAME_SAMPLES) {
      const slice = this.out.slice(this.outRead, this.outRead + FRAME_SAMPLES);
      this.outRead += FRAME_SAMPLES;

      const buffer = new ArrayBuffer(slice.length * 2);
      const view = new DataView(buffer);
      for (let i = 0; i < slice.length; i++) {
        view.setInt16(i * 2, slice[i]!, true);
      }

      frames.push(arrayBufferToBase64(buffer));
    }

    if (this.outRead > 0x4000) {
      this.out = this.out.slice(this.outRead);
      this.outRead = 0;
    }

    return frames;
  }
}

type AsrEvent =
  | { type: 'status'; status: string; [k: string]: unknown }
  | { type: 'error'; message: string; [k: string]: unknown }
  | { type: 'transcript.delta'; item_id?: string; delta: string }
  | { type: 'transcript.completed'; item_id?: string; transcript: string }
  | { type: string; [k: string]: unknown };

export const useRealtimeAsr = () => {
  const [listening, setListening] = useState(false);
  const [starting, setStarting] = useState(false);
  const [text, setText] = useState('');

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sinkRef = useRef<GainNode | null>(null);

  const chunkerRef = useRef<Pcm16kChunker | null>(null);
  const listeningRef = useRef(false);
  const startingRef = useRef(false);

  const segmentsRef = useRef<string[]>([]);
  const currentItemIdRef = useRef<string | null>(null);
  const currentPartialRef = useRef('');

  const resetText = useCallback(() => {
    segmentsRef.current = [];
    currentItemIdRef.current = null;
    currentPartialRef.current = '';
    setText('');
  }, []);

  const updateText = useCallback(() => {
    const prefix = segmentsRef.current.join(' ');
    const partial = currentPartialRef.current;
    const merged = [prefix, partial].filter(Boolean).join(prefix ? ' ' : '');
    setText(merged);
  }, []);

  const cleanupAudio = useCallback(async () => {
    try {
      processorRef.current?.disconnect();
    } catch {
      // ignore
    }
    try {
      sourceRef.current?.disconnect();
    } catch {
      // ignore
    }
    try {
      sinkRef.current?.disconnect();
    } catch {
      // ignore
    }

    processorRef.current = null;
    sourceRef.current = null;
    sinkRef.current = null;
    chunkerRef.current = null;

    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      mediaStreamRef.current = null;
    }

    if (audioContextRef.current) {
      try {
        await audioContextRef.current.close();
      } catch {
        // ignore
      }
      audioContextRef.current = null;
    }
  }, []);

  const start = useCallback(
    async (config?: { language?: string }) => {
      if (listeningRef.current || startingRef.current) return;
      startingRef.current = true;
      setStarting(true);

      resetText();

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });

        mediaStreamRef.current = stream;

        const audioContext = new AudioContext();
        audioContextRef.current = audioContext;
        await audioContext.resume();
        const source = audioContext.createMediaStreamSource(stream);
        sourceRef.current = source;

        const processor = audioContext.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        const sink = audioContext.createGain();
        sink.gain.value = 0;
        sinkRef.current = sink;

        const chunker = new Pcm16kChunker(audioContext.sampleRate);
        chunkerRef.current = chunker;

        processor.onaudioprocess = (e) => {
          if (!listeningRef.current) return;
          const input = e.inputBuffer.getChannelData(0);
          const frames = chunker.push(input);
          for (const frame of frames) {
            window.electron.ipcRenderer.sendMessage('asr:audio', frame);
          }
        };

        source.connect(processor);
        processor.connect(sink);
        sink.connect(audioContext.destination);

        window.electron.ipcRenderer.sendMessage('asr:start', {
          language: config?.language ?? 'zh',
          enable_server_vad: true,
          server_vad: { threshold: 0.2, silence_duration_ms: 800 },
          sample_rate: TARGET_SAMPLE_RATE,
        });

        listeningRef.current = true;
        setListening(true);
      } catch (error) {
        await cleanupAudio();
        window.electron.ipcRenderer.sendMessage('asr:stop');
        toast.error('麦克风权限获取失败，请检查系统/浏览器权限设置。');
        throw error;
      } finally {
        startingRef.current = false;
        setStarting(false);
      }
    },
    [cleanupAudio, resetText],
  );

  const stop = useCallback(async () => {
    if (!listeningRef.current && !startingRef.current) return;

    listeningRef.current = false;
    setListening(false);
    startingRef.current = false;
    setStarting(false);

    window.electron.ipcRenderer.sendMessage('asr:stop');
    await cleanupAudio();
  }, [cleanupAudio]);

  useEffect(() => {
    const off = window.electron.ipcRenderer.on('asr:event', (payload) => {
      const evt = payload as AsrEvent;
      if (!evt || typeof evt !== 'object') return;

      if (evt.type === 'error') {
        // Extra details may exist in `raw`; keep toast short and log details.
        // eslint-disable-next-line no-console
        console.error('[ASR] error event', evt);
        if ((evt as any).code === 'parse_error') {
          return;
        }
        if (typeof evt.message === 'string' && evt.message) {
          toast.error(`语音服务错误：${evt.message}`);
        } else {
          toast.error('语音服务错误');
        }
        return;
      }

      if (evt.type === 'transcript.delta') {
        if (typeof evt.delta !== 'string' || !evt.delta) return;
        const itemId = typeof evt.item_id === 'string' ? evt.item_id : null;
        if (itemId && currentItemIdRef.current && itemId !== currentItemIdRef.current) {
          segmentsRef.current.push(currentPartialRef.current);
          currentPartialRef.current = '';
        }
        if (itemId) currentItemIdRef.current = itemId;
        currentPartialRef.current += evt.delta;
        updateText();
        return;
      }

      if (evt.type === 'transcript.completed') {
        if (typeof evt.transcript !== 'string' || !evt.transcript) return;
        segmentsRef.current.push(evt.transcript);
        currentItemIdRef.current = null;
        currentPartialRef.current = '';
        updateText();
      }
    });

    return () => {
      off?.();
      stop().catch(() => {});
    };
  }, [stop, updateText]);

  return { listening, starting, text, start, stop, resetText };
};
