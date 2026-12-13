import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  RefreshCw,
  Send,
  Square,
  Video,
  X,
} from 'lucide-react';
import {
  formatBytes,
  formatDuration,
  getSupportedVideoMimeType,
  MAX_MULTI_CHUNK_FILE_BYTES,
} from '../lib/media';

interface VideoRecorderModalProps {
  lowDataMode: boolean;
  onSendPhoto: (file: File) => Promise<void>;
  onSendVideo: (
    bytes: Uint8Array,
    mimeType: string,
    fileName: string,
    durationMs: number
  ) => Promise<void>;
  onClose: () => void;
}

export const VideoRecorderModal: React.FC<VideoRecorderModalProps> = ({
  lowDataMode,
  onSendPhoto,
  onSendVideo,
  onClose,
}) => {
  const [captureMode, setCaptureMode] = useState<'photo' | 'video'>('photo');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [recording, setRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const [capturedPhotoUrl, setCapturedPhotoUrl] = useState<string | null>(null);
  const [capturedPhotoFile, setCapturedPhotoFile] = useState<File | null>(null);

  const [capturedVideoUrl, setCapturedVideoUrl] = useState<string | null>(null);
  const [capturedVideoBytes, setCapturedVideoBytes] = useState<Uint8Array | null>(null);
  const [capturedVideoMime, setCapturedVideoMime] = useState<string>('video/webm');

  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);

  const stopStream = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignore stop errors
      }
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const startCamera = useCallback(async () => {
    stopStream();
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera access is not supported on this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode,
          width: { ideal: lowDataMode ? 854 : 1280 },
          height: { ideal: lowDataMode ? 480 : 720 },
        },
        audio: captureMode === 'video',
      });
      streamRef.current = stream;
      if (videoPreviewRef.current) {
        videoPreviewRef.current.srcObject = stream;
      }
    } catch {
      setError(
        'Camera or microphone permission was denied. Enable permissions in your browser settings.'
      );
    }
  }, [captureMode, facingMode, lowDataMode, stopStream]);

  useEffect(() => {
    if (!capturedPhotoUrl && !capturedVideoUrl) {
      startCamera();
    }
    return () => {
      stopStream();
    };
  }, [startCamera, stopStream, capturedPhotoUrl, capturedVideoUrl]);

  useEffect(() => {
    return () => {
      if (capturedPhotoUrl) URL.revokeObjectURL(capturedPhotoUrl);
      if (capturedVideoUrl) URL.revokeObjectURL(capturedVideoUrl);
    };
  }, [capturedPhotoUrl, capturedVideoUrl]);

  const handleTakePhoto = () => {
    const videoEl = videoPreviewRef.current;
    if (!videoEl || !videoEl.videoWidth) return;

    const canvas = document.createElement('canvas');
    canvas.width = videoEl.videoWidth;
    canvas.height = videoEl.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `orvia-photo-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        setCapturedPhotoFile(file);
        setCapturedPhotoUrl(URL.createObjectURL(blob));
        stopStream();
      },
      'image/jpeg',
      0.88
    );
  };

  const handleStopRecording = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const handleStartRecording = () => {
    const stream = streamRef.current;
    if (!stream) return;
    setError(null);
    chunksRef.current = [];
    const mimeType = getSupportedVideoMimeType();

    try {
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: lowDataMode ? 550000 : 1100000,
        audioBitsPerSecond: lowDataMode ? 32000 : 64000,
      });
      recorderRef.current = recorder;
      const resolvedMime = recorder.mimeType || mimeType || 'video/webm';
      setCapturedVideoMime(resolvedMime);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: resolvedMime });
        if (blob.size > MAX_MULTI_CHUNK_FILE_BYTES) {
          setError(
            `Recorded video is ${formatBytes(blob.size)}, which exceeds the 8 MB encrypted transfer limit. Try a shorter clip.`
          );
          return;
        }
        const bytes = new Uint8Array(await blob.arrayBuffer());
        setCapturedVideoBytes(bytes);
        setCapturedVideoUrl(URL.createObjectURL(blob));
        stopStream();
      };

      startTimeRef.current = Date.now();
      setElapsedMs(0);
      setRecording(true);
      recorder.start(250);

      timerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - startTimeRef.current;
        setElapsedMs(elapsed);
        if (elapsed >= 45000) {
          handleStopRecording();
        }
      }, 200);
    } catch {
      setError('Unable to start video recording on this device.');
    }
  };

  const handleRetake = () => {
    if (capturedPhotoUrl) URL.revokeObjectURL(capturedPhotoUrl);
    if (capturedVideoUrl) URL.revokeObjectURL(capturedVideoUrl);
    setCapturedPhotoUrl(null);
    setCapturedPhotoFile(null);
    setCapturedVideoUrl(null);
    setCapturedVideoBytes(null);
    setElapsedMs(0);
    setError(null);
  };

  const handleSend = async () => {
    setSending(true);
    setError(null);
    try {
      if (capturedPhotoFile) {
        await onSendPhoto(capturedPhotoFile);
        onClose();
      } else if (capturedVideoBytes) {
        const ext = capturedVideoMime.includes('mp4') ? 'mp4' : 'webm';
        await onSendVideo(
          capturedVideoBytes,
          capturedVideoMime,
          `orvia-video-${Date.now()}.${ext}`,
          elapsedMs
        );
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to encrypt and send capture.');
      setSending(false);
    }
  };

  const hasCaptured = Boolean(capturedPhotoUrl || capturedVideoUrl);

  return (
    <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex flex-col">
      {/* Top Bar */}
      <div className="flex items-center justify-between px-4 py-3 text-white">
        <button
          type="button"
          onClick={() => {
            stopStream();
            onClose();
          }}
          aria-label="Close camera"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-white/10"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="text-sm font-semibold font-display tabular-nums">
          {recording ? `Recording · ${formatDuration(elapsedMs)}` : 'Encrypted Camera'}
        </div>

        {!hasCaptured && !recording ? (
          <button
            type="button"
            onClick={() =>
              setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
            }
            aria-label="Switch camera"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-white/10"
          >
            <RefreshCw className="w-5 h-5" />
          </button>
        ) : (
          <div className="w-[44px]" />
        )}
      </div>

      {/* Preview Stage */}
      <div className="flex-1 flex items-center justify-center px-4 overflow-hidden">
        {error ? (
          <div className="max-w-sm rounded-2xl bg-[#0F1418] border border-zinc-800 p-5 text-center space-y-3 text-white">
            <p className="text-sm text-rose-300">{error}</p>
            <button
              type="button"
              onClick={handleRetake}
              className="rounded-xl bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-semibold min-h-[44px]"
            >
              Retry Camera
            </button>
          </div>
        ) : capturedPhotoUrl ? (
          <img
            src={capturedPhotoUrl}
            alt="Captured preview"
            className="max-h-full max-w-full rounded-2xl object-contain"
          />
        ) : capturedVideoUrl ? (
          <video
            src={capturedVideoUrl}
            controls
            playsInline
            className="max-h-full max-w-full rounded-2xl bg-black"
          />
        ) : (
          <video
            ref={videoPreviewRef}
            autoPlay
            muted
            playsInline
            className="max-h-full max-w-full rounded-2xl bg-black object-contain"
          />
        )}
      </div>

      {/* Controls */}
      <div className="px-6 py-5 pb-safe flex flex-col items-center gap-4 text-white">
        {!hasCaptured && !recording && (
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/10">
            <button
              type="button"
              onClick={() => setCaptureMode('photo')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold min-h-[38px] transition-colors ${
                captureMode === 'photo' ? 'bg-teal-700 text-white' : 'text-white/75'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Photo</span>
            </button>
            <button
              type="button"
              onClick={() => setCaptureMode('video')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold min-h-[38px] transition-colors ${
                captureMode === 'video' ? 'bg-teal-700 text-white' : 'text-white/75'
              }`}
            >
              <Video className="w-3.5 h-3.5" />
              <span>Video</span>
            </button>
          </div>
        )}

        {hasCaptured ? (
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={handleRetake}
              disabled={sending}
              className="rounded-xl border border-white/25 px-5 py-2.5 text-sm font-semibold hover:bg-white/10 min-h-[44px]"
            >
              Retake
            </button>
            <button
              type="button"
              onClick={handleSend}
              disabled={sending}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 px-6 py-2.5 text-sm font-semibold min-h-[44px]"
            >
              <Send className="w-4 h-4" />
              <span>{sending ? 'Encrypting...' : 'Send Encrypted'}</span>
            </button>
          </div>
        ) : captureMode === 'photo' ? (
          <button
            type="button"
            onClick={handleTakePhoto}
            aria-label="Capture photo"
            className="w-16 h-16 rounded-full border-4 border-white flex items-center justify-center bg-white/20 hover:bg-white/35 transition-colors"
          >
            <div className="w-12 h-12 rounded-full bg-white" />
          </button>
        ) : recording ? (
          <button
            type="button"
            onClick={handleStopRecording}
            aria-label="Stop recording video"
            className="w-16 h-16 rounded-full border-4 border-rose-400 flex items-center justify-center bg-rose-600 hover:bg-rose-700 transition-colors"
          >
            <Square className="w-6 h-6 fill-white text-white" />
          </button>
        ) : (
          <button
            type="button"
            onClick={handleStartRecording}
            aria-label="Start recording video"
            className="w-16 h-16 rounded-full border-4 border-white flex items-center justify-center bg-rose-600/80 hover:bg-rose-600 transition-colors"
          >
            <div className="w-6 h-6 rounded-full bg-rose-500" />
          </button>
        )}
      </div>
    </div>
  );
};
