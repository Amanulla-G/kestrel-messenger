import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  Clock,
  Download,
  FileText,
  Lock,
  Package,
  Pause,
  Play,
  Reply,
  Share2,
  Trash2,
  Video as VideoIcon,
  Image as ImageIcon,
} from 'lucide-react';
import type { DecryptedMessage, DeliveryStatus, UserPublic } from '../types';
import {
  canShareFilesOnDevice,
  formatBytes,
  formatDuration,
  formatMessageTime,
  shareDecryptedFile,
} from '../lib/media';

interface MessageBubbleProps {
  message: DecryptedMessage;
  isMine: boolean;
  isGroup: boolean;
  sender?: UserPublic;
  deliveryStatus: DeliveryStatus;
  lowDataMode: boolean;
  onResolveAttachment: (
    attachmentId: string,
    mimeType: string,
    chunkIds?: string[]
  ) => Promise<string>;
  onReply: (message: DecryptedMessage) => void;
  onDelete: (messageId: string) => void;
  onOpenImage: (url: string, title: string) => void;
}

export const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  isMine,
  isGroup,
  sender,
  deliveryStatus,
  lowDataMode,
  onResolveAttachment,
  onReply,
  onDelete,
  onOpenImage,
}) => {
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  // Voice playback state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playProgress, setPlayProgress] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.5 | 2>(1);

  useEffect(() => {
    // Auto-decrypt small images when Low Data Mode is off
    if (
      message.type === 'image' &&
      message.attachmentId &&
      !lowDataMode &&
      !mediaUrl &&
      !loadingMedia
    ) {
      let cancelled = false;
      setLoadingMedia(true);
      onResolveAttachment(
        message.attachmentId,
        message.payload.mimeType || 'image/webp',
        message.payload.chunkIds
      )
        .then((url) => {
          if (!cancelled) setMediaUrl(url);
        })
        .catch(() => {
          if (!cancelled) setMediaError('Could not decrypt image');
        })
        .finally(() => {
          if (!cancelled) setLoadingMedia(false);
        });
      return () => {
        cancelled = true;
      };
    }
  }, [
    message.type,
    message.attachmentId,
    message.payload.mimeType,
    message.payload.chunkIds,
    lowDataMode,
    mediaUrl,
    loadingMedia,
    onResolveAttachment,
  ]);

  const handleLoadMedia = async (): Promise<string | null> => {
    if (mediaUrl) return mediaUrl;
    if (!message.attachmentId) return null;
    setLoadingMedia(true);
    setMediaError(null);
    try {
      const url = await onResolveAttachment(
        message.attachmentId,
        message.payload.mimeType || 'application/octet-stream',
        message.payload.chunkIds
      );
      setMediaUrl(url);
      return url;
    } catch {
      setMediaError('Failed to decrypt attachment');
      return null;
    } finally {
      setLoadingMedia(false);
    }
  };

  const handleToggleVoice = async () => {
    let url = mediaUrl;
    if (!url) {
      url = await handleLoadMedia();
    }
    if (!url) return;

    if (!audioRef.current) {
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.playbackRate = playbackRate;
      audio.ontimeupdate = () => {
        if (audio.duration && Number.isFinite(audio.duration)) {
          setPlayProgress(audio.currentTime / audio.duration);
        }
      };
      audio.onended = () => {
        setIsPlaying(false);
        setPlayProgress(0);
      };
    }

    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      audioRef.current.playbackRate = playbackRate;
      await audioRef.current.play();
      setIsPlaying(true);
    }
  };

  const cyclePlaybackRate = () => {
    const next: 1 | 1.5 | 2 = playbackRate === 1 ? 1.5 : playbackRate === 1.5 ? 2 : 1;
    setPlaybackRate(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = next;
    }
  };

  const handleDownloadFile = async () => {
    const url = await handleLoadMedia();
    if (!url) return;
    const link = document.createElement('a');
    link.href = url;
    link.download = message.payload.fileName || 'encrypted-file';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleShareAttachment = async () => {
    const url = await handleLoadMedia();
    if (!url) return;
    try {
      const shared = await shareDecryptedFile(
        url,
        message.payload.fileName || `orvia-${message.type}`,
        message.payload.mimeType || 'application/octet-stream'
      );
      if (!shared) {
        await handleDownloadFile();
      }
    } catch {
      // User cancelled share sheet
    }
  };

  if (message.type === 'system') {
    return (
      <div className="flex justify-center my-2">
        <div className="inline-flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
          <Lock className="w-3 h-3 shrink-0" />
          <span>{message.payload.text}</span>
        </div>
      </div>
    );
  }

  const waveform = message.payload.waveform || [
    24, 48, 35, 62, 42, 78, 55, 30, 66, 84, 52, 40, 72, 60, 38, 82, 46, 28, 54, 68, 44, 34, 52, 30,
  ];

  const renderStatusTick = () => {
    if (!isMine) return null;
    if (deliveryStatus === 'sending') {
      return <Clock className="w-3.5 h-3.5 text-teal-100/80" aria-label="Sending" />;
    }
    if (deliveryStatus === 'sent') {
      return <Check className="w-3.5 h-3.5 text-teal-100/90" aria-label="Sent" />;
    }
    if (deliveryStatus === 'delivered') {
      return <CheckCheck className="w-3.5 h-3.5 text-teal-100/90" aria-label="Delivered" />;
    }
    return (
      <CheckCheck
        className="w-3.5 h-3.5 text-sky-200 dark:text-sky-300"
        aria-label="Read"
      />
    );
  };

  return (
    <div className={`group flex w-full ${isMine ? 'justify-end' : 'justify-start'}`}>
      <div className={`flex items-end gap-1.5 max-w-[85%] sm:max-w-[70%] ${isMine ? 'flex-row-reverse' : 'flex-row'}`}>
        <div
          className={`relative rounded-2xl px-3.5 py-2.5 ${
            isMine
              ? 'bg-teal-700 dark:bg-teal-700 text-white rounded-br-xs shadow-xs'
              : 'bg-white dark:bg-[#161D22] text-zinc-900 dark:text-zinc-100 border border-zinc-200/80 dark:border-zinc-800 rounded-bl-xs'
          }`}
        >
          {isGroup && !isMine && (
            <div className="text-xs font-semibold text-teal-700 dark:text-teal-400 mb-1">
              {sender?.displayName || 'Member'}
            </div>
          )}

          {message.payload.replyPreview && (
            <div
              className={`mb-2 rounded-xl px-2.5 py-1.5 text-xs ${
                isMine
                  ? 'bg-teal-800/65 text-teal-50'
                  : 'bg-zinc-100 dark:bg-[#0F1418] text-zinc-600 dark:text-zinc-300'
              }`}
            >
              <div className="font-semibold truncate">{message.payload.replySenderName || 'Reply'}</div>
              <div className="truncate opacity-90">{message.payload.replyPreview}</div>
            </div>
          )}

          {message.decryptionError ? (
            <div className="flex items-center gap-2 text-xs opacity-80 italic">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Message could not be decrypted on this device</span>
            </div>
          ) : (
            <>
              {message.type === 'text' && (
                <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">
                  {message.payload.text}
                </p>
              )}

              {message.type === 'voice' && (
                <div className="flex items-center gap-3 min-w-[210px] sm:min-w-[250px] py-0.5">
                  <button
                    type="button"
                    onClick={handleToggleVoice}
                    disabled={loadingMedia}
                    aria-label={isPlaying ? 'Pause voice note' : 'Play voice note'}
                    className={`min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center shrink-0 transition-colors ${
                      isMine
                        ? 'bg-white/20 hover:bg-white/30 text-white'
                        : 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white'
                    }`}
                  >
                    {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                  </button>

                  <div className="flex-1 flex flex-col gap-1">
                    <div className="flex items-center gap-0.5 h-7">
                      {waveform.map((val, idx) => {
                        const activeBar = idx / waveform.length <= playProgress;
                        return (
                          <div
                            key={idx}
                            className={`flex-1 rounded-full ${
                              isMine
                                ? activeBar
                                  ? 'bg-white'
                                  : 'bg-white/40'
                                : activeBar
                                ? 'bg-teal-700 dark:bg-teal-400'
                                : 'bg-zinc-300 dark:bg-zinc-600'
                            }`}
                            style={{ height: `${Math.max(20, val)}%` }}
                          />
                        );
                      })}
                    </div>
                    <div
                      className={`flex items-center justify-between text-[11px] font-mono tabular-nums ${
                        isMine ? 'text-teal-50/90' : 'text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      <span>{formatDuration(message.payload.durationMs || 0)}</span>
                      <button
                        type="button"
                        onClick={cyclePlaybackRate}
                        className="px-1.5 py-0.5 rounded hover:bg-black/10 font-semibold"
                      >
                        {playbackRate}x
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {message.type === 'image' && (
                <div className="space-y-1.5">
                  {mediaUrl ? (
                    <button
                      type="button"
                      onClick={() => onOpenImage(mediaUrl, message.payload.fileName || 'Encrypted photo')}
                      className="block rounded-xl overflow-hidden focus-visible:outline-2 focus-visible:outline-teal-400"
                    >
                      <img
                        src={mediaUrl}
                        alt={message.payload.fileName || 'Encrypted photo'}
                        referrerPolicy="no-referrer"
                        className="max-h-72 w-auto object-cover rounded-xl"
                      />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleLoadMedia}
                      disabled={loadingMedia}
                      className={`flex items-center gap-3 px-3.5 py-3 rounded-xl text-left w-full min-h-[52px] ${
                        isMine
                          ? 'bg-teal-800/60 hover:bg-teal-800 text-white'
                          : 'bg-zinc-100 dark:bg-[#0F1418] hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-100'
                      }`}
                    >
                      <ImageIcon className="w-5 h-5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">
                          {loadingMedia ? 'Decrypting photo...' : 'Tap to decrypt photo'}
                        </div>
                        <div className="text-[11px] opacity-80 font-mono tabular-nums">
                          {formatBytes(message.payload.compressedBytes || message.payload.fileSize || 0)}
                        </div>
                      </div>
                    </button>
                  )}
                  {message.payload.text && (
                    <p className="text-sm leading-relaxed whitespace-pre-wrap break-words pt-1">
                      {message.payload.text}
                    </p>
                  )}
                </div>
              )}

              {message.type === 'video' && (
                <div className="space-y-1.5">
                  {mediaUrl ? (
                    <video
                      src={mediaUrl}
                      controls
                      playsInline
                      className="max-h-80 w-full rounded-xl bg-black"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={handleLoadMedia}
                      disabled={loadingMedia}
                      className={`flex items-center gap-3 px-3.5 py-3 rounded-xl text-left w-full min-h-[54px] ${
                        isMine
                          ? 'bg-teal-800/60 hover:bg-teal-800 text-white'
                          : 'bg-zinc-100 dark:bg-[#0F1418] hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-100'
                      }`}
                    >
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          isMine ? 'bg-white/20' : 'bg-teal-700/10 text-teal-700 dark:text-teal-400'
                        }`}
                      >
                        <VideoIcon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold truncate">
                          {loadingMedia ? 'Decrypting video...' : message.payload.fileName || 'Encrypted video'}
                        </div>
                        <div className="text-[11px] opacity-80 font-mono tabular-nums">
                          {formatBytes(message.payload.fileSize || 0)}
                          {message.payload.durationMs
                            ? ` · ${formatDuration(message.payload.durationMs)}`
                            : ''}{' '}
                          · Tap to play
                        </div>
                      </div>
                    </button>
                  )}
                  {message.payload.text && (
                    <p className="text-sm leading-relaxed whitespace-pre-wrap break-words pt-1">
                      {message.payload.text}
                    </p>
                  )}
                </div>
              )}

              {(message.type === 'file' || message.type === 'app') && (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={handleDownloadFile}
                    disabled={loadingMedia}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-xl w-full text-left min-h-[52px] transition-colors ${
                      isMine
                        ? 'bg-teal-800/60 hover:bg-teal-800 text-white'
                        : 'bg-zinc-100 dark:bg-[#0F1418] hover:bg-zinc-200/80 dark:hover:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                    }`}
                  >
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        isMine ? 'bg-white/20' : 'bg-teal-700/10 text-teal-700 dark:text-teal-400'
                      }`}
                    >
                      {message.type === 'app' ? (
                        <Package className="w-5 h-5" />
                      ) : (
                        <FileText className="w-5 h-5" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium truncate">
                        {message.payload.fileName ||
                          (message.type === 'app' ? 'Encrypted application' : 'Encrypted document')}
                      </div>
                      <div className="text-[11px] opacity-80 font-mono tabular-nums">
                        {loadingMedia
                          ? 'Decrypting...'
                          : `${formatBytes(message.payload.fileSize || 0)} · ${
                              message.type === 'app' ? 'App package' : 'Tap to save'
                            }`}
                      </div>
                    </div>
                    <Download className="w-4 h-4 shrink-0 opacity-80" />
                  </button>
                  {message.payload.text && (
                    <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                      {message.payload.text}
                    </p>
                  )}
                </div>
              )}

              {mediaError && (
                <div className="mt-1 text-[11px] text-rose-200 dark:text-rose-400">
                  {mediaError}
                </div>
              )}
            </>
          )}

          <div
            className={`mt-1 flex items-center justify-end gap-1.5 text-[11px] font-mono tabular-nums ${
              isMine ? 'text-teal-50/85' : 'text-zinc-400 dark:text-zinc-500'
            }`}
          >
            {message.payload.originalBytes &&
              message.payload.compressedBytes &&
              message.payload.originalBytes > message.payload.compressedBytes && (
                <span className="opacity-85">
                  -{Math.round((1 - message.payload.compressedBytes / message.payload.originalBytes) * 100)}% data ·
                </span>
              )}
            <span>{formatMessageTime(message.createdAtMs)}</span>
            {renderStatusTick()}
          </div>
        </div>

        {/* Quick message actions */}
        <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-0.5 shrink-0">
          {message.attachmentId &&
            canShareFilesOnDevice(
              message.payload.fileName || `orvia-${message.type}`,
              message.payload.mimeType || 'application/octet-stream'
            ) && (
              <button
                type="button"
                onClick={handleShareAttachment}
                aria-label="Share to mobile apps"
                className="p-2 rounded-lg text-zinc-400 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 min-h-[36px] min-w-[36px] flex items-center justify-center"
              >
                <Share2 className="w-3.5 h-3.5" />
              </button>
            )}
          <button
            type="button"
            onClick={() => onReply(message)}
            aria-label="Reply to message"
            className="p-2 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 min-h-[36px] min-w-[36px] flex items-center justify-center"
          >
            <Reply className="w-3.5 h-3.5" />
          </button>
          {isMine && (
            <button
              type="button"
              onClick={() => onDelete(message.id)}
              aria-label="Delete message"
              className="p-2 rounded-lg text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 min-h-[36px] min-w-[36px] flex items-center justify-center"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
