export interface CompressedMediaResult {
  bytes: Uint8Array;
  mimeType: string;
  originalBytes: number;
  compressedBytes: number;
  fileName: string;
}

export const MAX_ENCRYPTED_ATTACHMENT_BYTES = 600 * 1024; // ~600 KB raw so base64 stays safely below Firestore 1MB doc cap

export async function compressImageFile(
  file: File,
  lowDataMode: boolean
): Promise<CompressedMediaResult> {
  const maxDimension = lowDataMode ? 840 : 1440;
  const quality = lowDataMode ? 0.62 : 0.84;

  const bitmap = await createImageBitmap(file);
  const ratio = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * ratio));
  const height = Math.max(1, Math.round(bitmap.height * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const raw = new Uint8Array(await file.arrayBuffer());
    return {
      bytes: raw,
      mimeType: file.type || 'image/jpeg',
      originalBytes: file.size,
      compressedBytes: raw.byteLength,
      fileName: file.name,
    };
  }

  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const targetMime = 'image/webp';
  let blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, targetMime, quality)
  );
  if (!blob || blob.size > MAX_ENCRYPTED_ATTACHMENT_BYTES) {
    blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', Math.min(quality, 0.58))
    );
  }

  if (!blob) {
    const raw = new Uint8Array(await file.arrayBuffer());
    return {
      bytes: raw,
      mimeType: file.type || 'image/jpeg',
      originalBytes: file.size,
      compressedBytes: raw.byteLength,
      fileName: file.name,
    };
  }

  const bytes = new Uint8Array(await blob.arrayBuffer());
  return {
    bytes,
    mimeType: blob.type || targetMime,
    originalBytes: file.size,
    compressedBytes: bytes.byteLength,
    fileName: file.name.replace(/\.[^.]+$/, '.webp'),
  };
}

export function getSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatMessageTime(ms: number): string {
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatChatListTime(ms: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  const isToday =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  if (isToday) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const diffDays = Math.floor((now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 7) {
    return d.toLocaleDateString([], { weekday: 'short' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export async function compressAvatarFile(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const size = 200;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Unable to process image.');
  }

  // Center-crop square
  const minSide = Math.min(bitmap.width, bitmap.height);
  const sx = Math.floor((bitmap.width - minSide) / 2);
  const sy = Math.floor((bitmap.height - minSide) / 2);
  ctx.drawImage(bitmap, sx, sy, minSide, minSide, 0, 0, size, size);
  bitmap.close();

  let dataUrl = canvas.toDataURL('image/webp', 0.78);
  if (!dataUrl.startsWith('data:image/webp') || dataUrl.length > 60000) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.72);
  }
  if (dataUrl.length > 60000) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.5);
  }
  if (dataUrl.length > 65000) {
    throw new Error('Profile image is too complex to compress below 64 KB.');
  }
  return dataUrl;
}

export interface ParsedContactEntry {
  name: string;
  phoneNumber: string;
}

export function parseVCardContacts(vcfText: string): ParsedContactEntry[] {
  const cards = vcfText.split(/BEGIN:VCARD/i).slice(1);
  const results: ParsedContactEntry[] = [];

  for (const card of cards) {
    const lines = card.replace(/\r\n[ \t]/g, '').split(/\r?\n/);
    let name = '';
    const phones: string[] = [];

    for (const line of lines) {
      if (/^FN[;:]/i.test(line)) {
        const val = line.split(':').slice(1).join(':').trim();
        if (val) name = val;
      } else if (/^N[;:]/i.test(line) && !name) {
        const parts = line.split(':').slice(1).join(':').split(';').filter(Boolean);
        if (parts.length > 0) name = parts.reverse().join(' ').trim();
      } else if (/^TEL[;:]/i.test(line)) {
        const tel = line.split(':').slice(1).join(':').trim();
        if (tel) phones.push(tel);
      }
    }

    for (const phone of phones) {
      if (phone.replace(/\D/g, '').length >= 7) {
        results.push({
          name: (name || phone).slice(0, 80),
          phoneNumber: phone.slice(0, 32),
        });
      }
    }
  }

  return results;
}

export const CHUNK_BYTE_SIZE = 550 * 1024;
export const MAX_MULTI_CHUNK_FILE_BYTES = 8 * 1024 * 1024; // 8 MB encrypted multi-chunk limit

export function splitBytesIntoChunks(
  bytes: Uint8Array,
  chunkSize: number = CHUNK_BYTE_SIZE
): Uint8Array[] {
  if (bytes.byteLength <= chunkSize) {
    return [bytes];
  }
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    chunks.push(bytes.subarray(offset, Math.min(offset + chunkSize, bytes.byteLength)));
  }
  return chunks;
}

export function concatByteChunks(chunks: Uint8Array[]): Uint8Array {
  const totalLength = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

export function getSupportedVideoMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return 'video/webm';
  const candidates = [
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm',
    'video/mp4',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

const APP_EXTENSIONS = [
  '.apk',
  '.apks',
  '.xapk',
  '.aab',
  '.ipa',
  '.exe',
  '.msi',
  '.dmg',
  '.pkg',
  '.deb',
  '.rpm',
  '.appimage',
];

const APP_MIME_TYPES = new Set([
  'application/vnd.android.package-archive',
  'application/x-ios-app',
  'application/x-msdownload',
  'application/x-apple-diskimage',
  'application/x-msi',
  'application/vnd.debian.binary-package',
]);

export function classifyAttachmentType(
  file: Pick<File, 'name' | 'type'>
): 'image' | 'video' | 'voice' | 'app' | 'file' {
  const lowerName = (file.name || '').toLowerCase();
  const mime = (file.type || '').toLowerCase();

  if (
    APP_EXTENSIONS.some((ext) => lowerName.endsWith(ext)) ||
    APP_MIME_TYPES.has(mime)
  ) {
    return 'app';
  }
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'voice';
  return 'file';
}

export function canShareFilesOnDevice(fileName: string, mimeType: string): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  if (typeof navigator.canShare !== 'function') {
    return true;
  }
  try {
    const testFile = new File(['orvia'], fileName || 'attachment', {
      type: mimeType || 'application/octet-stream',
    });
    return navigator.canShare({ files: [testFile] });
  } catch {
    return false;
  }
}

export async function shareDecryptedFile(
  blobUrl: string,
  fileName: string,
  mimeType: string
): Promise<boolean> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  const response = await fetch(blobUrl);
  const blob = await response.blob();
  const resolvedType = mimeType || blob.type || 'application/octet-stream';
  const file = new File([blob], fileName || 'orvia-attachment', {
    type: resolvedType,
  });

  if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) {
    return false;
  }

  await navigator.share({
    title: fileName || 'Orvia Encrypted Attachment',
    files: [file],
  });
  return true;
}
