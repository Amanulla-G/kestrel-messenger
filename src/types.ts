import type { Timestamp } from 'firebase/firestore';

export type ThemeMode = 'system' | 'light' | 'dark';

export interface PublicKeyJwk {
  kty: string;
  crv: string;
  x: string;
  y: string;
  ext?: boolean;
  key_ops?: string[];
}

export interface UserPublic {
  uid: string;
  displayName: string;
  about: string;
  photoURL: string;
  publicKeyJwk: PublicKeyJwk;
  keyFingerprint: string;
  phoneHash: string;
  isOnline: boolean;
  discoverable: boolean;
  lastSeen: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface UserPrivateInfo {
  uid: string;
  email: string;
  phoneNumber: string;
  lowDataMode: boolean;
  batterySaver: boolean;
  readReceipts: boolean;
  notificationsEnabled: boolean;
  theme: ThemeMode;
  bytesSaved: number;
  bytesSent: number;
  bytesReceived: number;
  updatedAt: Timestamp | null;
}

export interface SyncedContact {
  id: string;
  uid: string;
  name: string;
  phoneNumber: string;
  phoneHash: string;
  matchedUid: string;
  updatedAt: Timestamp | null;
}

export interface UserPrivateBackup {
  uid: string;
  salt: string;
  iv: string;
  ciphertext: string;
  messageCount: number;
  backupSizeBytes: number;
  updatedAt: Timestamp | null;
}

export type MessageType = 'text' | 'voice' | 'video' | 'file' | 'image' | 'app' | 'system';

export interface Chat {
  id: string;
  type: 'direct' | 'group';
  name: string;
  description: string;
  createdBy: string;
  memberUids: string[];
  adminUids: string[];
  keyVersion: number;
  lastMessageType: 'none' | MessageType;
  lastMessageSenderId: string;
  lastMessageCiphertext: string;
  lastMessageIv: string;
  lastMessageKeyVersion: number;
  lastMessageAt: Timestamp | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ChatMember {
  uid: string;
  role: 'admin' | 'member';
  wrappedKeyCiphertext: string;
  wrappedKeyIv: string;
  wrappedByUid: string;
  wrappedByPubKey: PublicKeyJwk;
  keyVersion: number;
  lastDeliveredAt: Timestamp | null;
  lastReadAt: Timestamp | null;
  muted: boolean;
  joinedAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ChatMessageDoc {
  id: string;
  senderId: string;
  type: MessageType;
  ciphertext: string;
  iv: string;
  keyVersion: number;
  attachmentId: string;
  replyToId: string;
  createdAt: Timestamp | null;
}

export interface DecryptedMessagePayload {
  text: string;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  durationMs?: number;
  waveform?: number[];
  originalBytes?: number;
  compressedBytes?: number;
  chunkIds?: string[];
  replyPreview?: string;
  replySenderName?: string;
}

export interface DecryptedMessage {
  id: string;
  chatId: string;
  senderId: string;
  type: MessageType;
  keyVersion: number;
  attachmentId: string;
  replyToId: string;
  createdAtMs: number;
  pending?: boolean;
  decryptionError?: boolean;
  payload: DecryptedMessagePayload;
}

export type DeliveryStatus = 'sending' | 'sent' | 'delivered' | 'read';

export interface ChatAttachmentDoc {
  id: string;
  senderId: string;
  ciphertext: string;
  iv: string;
  keyVersion: number;
  byteLength: number;
  createdAt: Timestamp | null;
}

export interface IdentityKeyRecord {
  uid: string;
  publicKeyJwk: PublicKeyJwk;
  privateKeyJwk: JsonWebKey;
  fingerprint: string;
  createdAt: number;
}
