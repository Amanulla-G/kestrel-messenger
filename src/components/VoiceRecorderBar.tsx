import React, { useEffect, useRef, useState } from 'react';
import { Mic, Send, Trash2 } from 'lucide-react';
import { formatDuration, getSupportedAudioMimeType, MAX_ENCRYPTED_ATTACHMENT_BYTES } from '../lib/media';

interface VoiceRecorderBarProps {
  lowDataMode: boolean;
  onSendVoice: (bytes: Uint8Array, mimeType: string, durationMs: number, waveform: number[]) => Promise<void>;
  onCancel: () => void;
}

export const VoiceRecorderBar: React.FC<VoiceRecorderBarProps> = ({
  lowDataMode,
  onSendVoice,
  onCancel,
}) => {
  const [durationMs, setDurationMs] = useState(0);
  const [levels, setLevels] = useState<number[]>(new Array(24).fill(18));
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const waveformHistoryRef = useRef<number[]>([]);
  const startTimeRef = useRef<number>(Date.now());
  const mimeTypeRef = useRef<string>('audio/webm');
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;

    async function startRecording() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const mimeType = getSupportedAudioMimeType();
        mimeTypeRef.current = mimeType || 'audio/webm';
        const recorder = new MediaRecorder(stream, {
          ...(mimeType ? { mimeType } : {}),
          audioBitsPerSecond: lowDataMode ? 16000 : 28000,
        });
        recorderRef.current = recorder;
        chunksRef.current = [];
        waveformHistoryRef.current = [];
        startTimeRef.current = Date.now();

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            chunksRef.current.push(e.data);
          }
        };

        recorder.start(250);

        // Live waveform visualization via Web Audio AnalyserNode
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);

          const tick = () => {
            if (!active) return;
            analyser.getByteFrequencyData(dataArray);
            const avg =
              dataArray.reduce((acc, val) => acc + val, 0) / Math.max(1, dataArray.length);
            const normalized = Math.min(100, Math.max(12, Math.round((avg / 180) * 100)));
            waveformHistoryRef.current.push(normalized);
            setLevels((prev) => [...prev.slice(1), normalized]);
            setDurationMs(Date.now() - startTimeRef.current);
            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        }
      } catch {
        setError('Microphone permission denied or unavailable.');
      }
    }

    startRecording();

    const timer = setInterval(() => {
      setDurationMs(Date.now() - startTimeRef.current);
    }, 250);

    return () => {
      active = false;
      clearInterval(timer);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      audioCtxRef.current?.close().catch(() => {});
    };
  }, [lowDataMode]);

  const handleStopAndSend = async () => {
    const recorder = recorderRef.current;
    if (!recorder || sending) return;
    setSending(true);

    try {
      const blob = await new Promise<Blob>((resolve) => {
        if (recorder.state === 'inactive') {
          resolve(new Blob(chunksRef.current, { type: mimeTypeRef.current }));
          return;
        }
        recorder.onstop = () => {
          resolve(new Blob(chunksRef.current, { type: mimeTypeRef.current }));
        };
        recorder.stop();
      });

      streamRef.current?.getTracks().forEach((t) => t.stop());

      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (bytes.byteLength === 0) {
        onCancel();
        return;
      }
      if (bytes.byteLength > MAX_ENCRYPTED_ATTACHMENT_BYTES) {
        setError('Voice note exceeds 600 KB encrypted limit. Keep recordings concise.');
        setSending(false);
        return;
      }

      // Downsample waveform to 28 bars
      const rawWave = waveformHistoryRef.current;
      const bars: number[] = [];
      const targetLen = 28;
      if (rawWave.length === 0) {
        for (let i = 0; i < targetLen; i++) bars.push(35);
      } else {
        for (let i = 0; i < targetLen; i++) {
          const idx = Math.floor((i / targetLen) * rawWave.length);
          bars.push(rawWave[idx] || 25);
        }
      }

      await onSendVoice(
        bytes,
        blob.type || mimeTypeRef.current,
        Math.max(500, Date.now() - startTimeRef.current),
        bars
      );
      onCancel();
    } catch {
      setError('Failed to encrypt and send voice note.');
      setSending(false);
    }
  };

  if (error) {
    return (
      <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900">
        <span className="text-xs text-rose-700 dark:text-rose-300">{error}</span>
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#161D22] text-xs font-medium text-zinc-700 dark:text-zinc-200 min-h-[44px]"
        >
          Dismiss
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 w-full">
      <button
        type="button"
        onClick={onCancel}
        aria-label="Discard voice recording"
        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
      >
        <Trash2 className="w-5 h-5" />
      </button>

      <div className="flex-1 flex items-center gap-3 px-4 py-2 rounded-2xl bg-zinc-100 dark:bg-[#161D22] border border-zinc-200/80 dark:border-zinc-800 min-h-[44px]">
        <Mic className="w-4 h-4 text-rose-500 shrink-0" />
        <span className="text-xs font-mono tabular-nums font-semibold text-zinc-800 dark:text-zinc-100 w-11 shrink-0">
          {formatDuration(durationMs)}
        </span>
        <div className="flex-1 flex items-center gap-0.5 h-6 overflow-hidden">
          {levels.map((lvl, idx) => (
            <div
              key={idx}
              className="flex-1 rounded-full bg-teal-700 dark:bg-teal-400 transition-transform"
              style={{ height: `${Math.max(18, lvl)}%` }}
            />
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={handleStopAndSend}
        disabled={sending}
        aria-label="Encrypt and send voice message"
        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-60 text-white transition-colors"
      >
        <Send className="w-5 h-5" />
      </button>
    </div>
  );
};
