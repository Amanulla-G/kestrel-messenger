import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  deleteDoc,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  computePhoneHash,
  decryptBackupWithPassphrase,
  decryptBase64ToBytes,
  encryptBackupWithPassphrase,
  encryptBytesToBase64,
  encryptJsonPayload,
  generateIdentityKeyPair,
  generateRoomKey,
  importPrivateKey,
  loadAllSealedRoomKeysForUser,
  loadLocalIdentityKey,
  loadSealedRoomKey,
  normalizePhoneNumber,
  saveLocalIdentityKey,
  saveSealedRoomKey,
  unwrapRoomKeyFromMember,
  wrapRoomKeyForMember,
} from './crypto';
import type {
  Chat,
  ChatAttachmentDoc,
  ChatMember,
  DecryptedMessagePayload,
  IdentityKeyRecord,
  MessageType,
  PublicKeyJwk,
  SyncedContact,
  UserPrivateBackup,
  UserPrivateInfo,
  UserPublic,
} from '../types';
import {
  CHUNK_BYTE_SIZE,
  concatByteChunks,
  MAX_MULTI_CHUNK_FILE_BYTES,
  splitBytesIntoChunks,
} from './media';

const ROOM_KEY_STORAGE_PREFIX = 'kestrel_rk_v1_';

function getRoomKeyCacheId(uid: string, chatId: string, keyVersion: number): string {
  return `${ROOM_KEY_STORAGE_PREFIX}${uid}_${chatId}_${keyVersion}`;
}

export async function cacheRoomKeyLocally(
  uid: string,
  chatId: string,
  keyVersion: number,
  roomKey: CryptoKey
): Promise<void> {
  try {
    const jwk = await crypto.subtle.exportKey('jwk', roomKey);
    const id = getRoomKeyCacheId(uid, chatId, keyVersion);
    await saveSealedRoomKey(id, uid, jwk);
    localStorage.removeItem(id);
  } catch {
    // Ignore storage limits
  }
}

export async function loadCachedRoomKey(
  uid: string,
  chatId: string,
  keyVersion: number
): Promise<CryptoKey | null> {
  const id = getRoomKeyCacheId(uid, chatId, keyVersion);
  try {
    const sealedJwk = await loadSealedRoomKey(id);
    if (sealedJwk) {
      return await crypto.subtle.importKey('jwk', sealedJwk, { name: 'AES-GCM', length: 256 }, true, [
        'encrypt',
        'decrypt',
      ]);
    }

    // Migrate & scrub legacy localStorage room key if present
    const legacyRaw = localStorage.getItem(id);
    if (legacyRaw) {
      const jwk = JSON.parse(legacyRaw) as JsonWebKey;
      await saveSealedRoomKey(id, uid, jwk);
      localStorage.removeItem(id);
      return await crypto.subtle.importKey('jwk', jwk, { name: 'AES-GCM', length: 256 }, true, [
        'encrypt',
        'decrypt',
      ]);
    }
    return null;
  } catch {
    return null;
  }
}

export async function exportAllCachedRoomKeys(uid: string): Promise<Record<string, string>> {
  const result = await loadAllSealedRoomKeysForUser(uid);
  const prefix = `${ROOM_KEY_STORAGE_PREFIX}${uid}_`;
  const legacyKeys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(prefix)) {
      legacyKeys.push(key);
    }
  }
  for (const key of legacyKeys) {
    const val = localStorage.getItem(key);
    if (val) {
      try {
        const jwk = JSON.parse(val) as JsonWebKey;
        await saveSealedRoomKey(key, uid, jwk);
        result[key] = val;
        localStorage.removeItem(key);
      } catch {
        // Skip invalid entry
      }
    }
  }
  return result;
}

export async function importCachedRoomKeys(uid: string, keys: Record<string, string>): Promise<void> {
  const expectedPrefix = `${ROOM_KEY_STORAGE_PREFIX}${uid}_`;
  for (const [k, v] of Object.entries(keys)) {
    if (!k.startsWith(expectedPrefix)) continue;
    try {
      const jwk = JSON.parse(v) as JsonWebKey;
      await saveSealedRoomKey(k, uid, jwk);
      localStorage.removeItem(k);
    } catch {
      // Ignore storage quota or malformed entries
    }
  }
}

export async function resolveMemberRoomKey(
  uid: string,
  chatId: string,
  member: ChatMember,
  myPrivateKey: CryptoKey,
  requestedVersion?: number
): Promise<CryptoKey | null> {
  const targetVersion = requestedVersion || member.keyVersion;
  const cached = await loadCachedRoomKey(uid, chatId, targetVersion);
  if (cached) return cached;

  if (targetVersion !== member.keyVersion) {
    return null;
  }

  try {
    const unwrapped = await unwrapRoomKeyFromMember(
      member.wrappedKeyCiphertext,
      member.wrappedKeyIv,
      myPrivateKey,
      member.wrappedByPubKey
    );
    await cacheRoomKeyLocally(uid, chatId, member.keyVersion, unwrapped);
    return unwrapped;
  } catch {
    return null;
  }
}

export async function checkRemoteBackupExists(uid: string): Promise<UserPrivateBackup | null> {
  const path = `users/${uid}/private/backup`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'backup'));
    return snap.exists() ? (snap.data() as UserPrivateBackup) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function provisionUserProfileAndKeys(
  user: User,
  forcedIdentity?: IdentityKeyRecord
): Promise<{
  identity: IdentityKeyRecord;
  privateInfo: UserPrivateInfo;
  publicProfile: UserPublic;
}> {
  const uid = user.uid;
  let identity = forcedIdentity || (await loadLocalIdentityKey(uid));
  if (!identity) {
    identity = await generateIdentityKeyPair(uid);
  }

  const pubRef = doc(db, 'users_public', uid);
  let publicProfile: UserPublic;
  try {
    const pubSnap = await getDoc(pubRef);
    if (!pubSnap.exists()) {
      const payload = {
        uid,
        displayName: (user.displayName || user.email?.split('@')[0] || 'Orvia User').slice(0, 80),
        about: 'Available · End-to-end encrypted',
        photoURL: (user.photoURL || '').slice(0, 65536),
        publicKeyJwk: identity.publicKeyJwk,
        keyFingerprint: identity.fingerprint,
        phoneHash: '',
        isOnline: true,
        discoverable: true,
        lastSeen: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(pubRef, payload);
      publicProfile = { ...payload, lastSeen: null, updatedAt: null };
    } else {
      const existing = pubSnap.data() as UserPublic;
      const resolvedPhoneHash = existing.phoneHash ?? '';
      if (existing.keyFingerprint !== identity.fingerprint) {
        await updateDoc(pubRef, {
          publicKeyJwk: identity.publicKeyJwk,
          keyFingerprint: identity.fingerprint,
          discoverable: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(pubRef, {
          isOnline: true,
          discoverable: true,
          ...(existing.phoneHash === undefined ? { phoneHash: '' } : {}),
          lastSeen: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      publicProfile = {
        ...existing,
        phoneHash: resolvedPhoneHash,
        publicKeyJwk: identity.publicKeyJwk,
        keyFingerprint: identity.fingerprint,
        isOnline: true,
        discoverable: true,
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users_public/${uid}`);
  }

  const privRef = doc(db, 'users', uid, 'private', 'info');
  let privateInfo: UserPrivateInfo;
  try {
    const privSnap = await getDoc(privRef);
    if (!privSnap.exists()) {
      const defaults = {
        uid,
        email: (user.email || '').slice(0, 254),
        phoneNumber: '',
        lowDataMode: false,
        batterySaver: false,
        readReceipts: true,
        notificationsEnabled: false,
        theme: 'system' as const,
        bytesSaved: 0,
        bytesSent: 0,
        bytesReceived: 0,
        updatedAt: serverTimestamp(),
      };
      await setDoc(privRef, defaults);
      privateInfo = { ...defaults, updatedAt: null };
    } else {
      const existingPriv = privSnap.data() as UserPrivateInfo;
      if (existingPriv.phoneNumber === undefined) {
        await updateDoc(privRef, {
          phoneNumber: '',
          updatedAt: serverTimestamp(),
        });
      }
      privateInfo = {
        ...existingPriv,
        phoneNumber: existingPriv.phoneNumber ?? '',
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/private/info`);
  }

  return { identity, privateInfo, publicProfile };
}

export async function updatePresence(uid: string, isOnline: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'users_public', uid), {
      isOnline,
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-critical presence update failure on unload
  }
}

export async function updatePublicProfileDetails(
  uid: string,
  displayName: string,
  about: string,
  photoURL: string,
  rawPhoneNumber?: string
): Promise<{ phoneNumber: string; phoneHash: string }> {
  const pubPath = `users_public/${uid}`;
  const privPath = `users/${uid}/private/info`;
  const normalizedPhone = rawPhoneNumber ? normalizePhoneNumber(rawPhoneNumber) : '';
  const phoneHash = normalizedPhone ? await computePhoneHash(normalizedPhone) : '';

  try {
    await updateDoc(doc(db, 'users_public', uid), {
      displayName: displayName.trim().slice(0, 80) || 'Orvia User',
      about: about.trim().slice(0, 160),
      photoURL: photoURL.trim().slice(0, 65536),
      ...(rawPhoneNumber !== undefined ? { phoneHash } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, pubPath);
  }

  if (rawPhoneNumber !== undefined) {
    try {
      await updateDoc(doc(db, 'users', uid, 'private', 'info'), {
        phoneNumber: normalizedPhone.slice(0, 32),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, privPath);
    }
  }

  return { phoneNumber: normalizedPhone, phoneHash };
}

export async function updateUserSettings(
  uid: string,
  updates: Partial<
    Pick<
      UserPrivateInfo,
      | 'lowDataMode'
      | 'batterySaver'
      | 'readReceipts'
      | 'notificationsEnabled'
      | 'theme'
      | 'bytesSaved'
      | 'bytesSent'
      | 'bytesReceived'
    >
  >
): Promise<void> {
  const path = `users/${uid}/private/info`;
  try {
    await updateDoc(doc(db, 'users', uid, 'private', 'info'), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateDiscoverable(uid: string, discoverable: boolean): Promise<void> {
  const path = `users_public/${uid}`;
  try {
    await updateDoc(doc(db, 'users_public', uid), {
      discoverable,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchDirectoryUsers(currentUid: string): Promise<UserPublic[]> {
  const path = 'users_public';
  try {
    const q = query(
      collection(db, 'users_public'),
      where('discoverable', '==', true),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as UserPublic)
      .filter((u) => u.uid !== currentUid);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function makeDirectChatId(uidA: string, uidB: string): string {
  const sorted = [uidA, uidB].sort();
  return `dm_${sorted[0].slice(0, 48)}_${sorted[1].slice(0, 48)}`;
}

export async function getOrCreateDirectChat(
  myIdentity: IdentityKeyRecord,
  peer: UserPublic
): Promise<string> {
  const chatId = makeDirectChatId(myIdentity.uid, peer.uid);
  const chatPath = `chats/${chatId}`;
  try {
    const existingSnap = await getDoc(doc(db, 'chats', chatId));
    if (existingSnap.exists()) {
      return chatId;
    }

    const myPrivKey = await importPrivateKey(myIdentity.privateKeyJwk);
    const roomKey = await generateRoomKey();
    const wrappedForMe = await wrapRoomKeyForMember(
      roomKey,
      myPrivKey,
      myIdentity.publicKeyJwk
    );
    const wrappedForPeer = await wrapRoomKeyForMember(roomKey, myPrivKey, peer.publicKeyJwk);

    const batch = writeBatch(db);
    const chatRef = doc(db, 'chats', chatId);
    batch.set(chatRef, {
      id: chatId,
      type: 'direct',
      name: '',
      description: '',
      createdBy: myIdentity.uid,
      memberUids: [myIdentity.uid, peer.uid],
      adminUids: [myIdentity.uid, peer.uid],
      keyVersion: 1,
      lastMessageType: 'none',
      lastMessageSenderId: '',
      lastMessageCiphertext: '',
      lastMessageIv: '',
      lastMessageKeyVersion: 0,
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'chats', chatId, 'members', myIdentity.uid), {
      uid: myIdentity.uid,
      role: 'admin',
      wrappedKeyCiphertext: wrappedForMe.wrappedKeyCiphertext,
      wrappedKeyIv: wrappedForMe.wrappedKeyIv,
      wrappedByUid: myIdentity.uid,
      wrappedByPubKey: myIdentity.publicKeyJwk,
      keyVersion: 1,
      lastDeliveredAt: serverTimestamp(),
      lastReadAt: serverTimestamp(),
      muted: false,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'chats', chatId, 'members', peer.uid), {
      uid: peer.uid,
      role: 'admin',
      wrappedKeyCiphertext: wrappedForPeer.wrappedKeyCiphertext,
      wrappedKeyIv: wrappedForPeer.wrappedKeyIv,
      wrappedByUid: myIdentity.uid,
      wrappedByPubKey: myIdentity.publicKeyJwk,
      keyVersion: 1,
      lastDeliveredAt: serverTimestamp(),
      lastReadAt: serverTimestamp(),
      muted: false,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    await cacheRoomKeyLocally(myIdentity.uid, chatId, 1, roomKey);
    return chatId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, chatPath);
  }
}

export async function createGroupChat(
  myIdentity: IdentityKeyRecord,
  name: string,
  description: string,
  peers: UserPublic[]
): Promise<string> {
  const chatId = `grp_${crypto.randomUUID().replace(/-/g, '')}`;
  const chatPath = `chats/${chatId}`;
  try {
    const uniquePeers = peers.filter((p) => p.uid !== myIdentity.uid).slice(0, 24);
    const memberUids = [myIdentity.uid, ...uniquePeers.map((p) => p.uid)];
    const myPrivKey = await importPrivateKey(myIdentity.privateKeyJwk);
    const roomKey = await generateRoomKey();

    const batch = writeBatch(db);
    batch.set(doc(db, 'chats', chatId), {
      id: chatId,
      type: 'group',
      name: name.trim().slice(0, 80) || 'Encrypted Group',
      description: description.trim().slice(0, 240),
      createdBy: myIdentity.uid,
      memberUids,
      adminUids: [myIdentity.uid],
      keyVersion: 1,
      lastMessageType: 'none',
      lastMessageSenderId: '',
      lastMessageCiphertext: '',
      lastMessageIv: '',
      lastMessageKeyVersion: 0,
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const wrappedMe = await wrapRoomKeyForMember(roomKey, myPrivKey, myIdentity.publicKeyJwk);
    batch.set(doc(db, 'chats', chatId, 'members', myIdentity.uid), {
      uid: myIdentity.uid,
      role: 'admin',
      wrappedKeyCiphertext: wrappedMe.wrappedKeyCiphertext,
      wrappedKeyIv: wrappedMe.wrappedKeyIv,
      wrappedByUid: myIdentity.uid,
      wrappedByPubKey: myIdentity.publicKeyJwk,
      keyVersion: 1,
      lastDeliveredAt: serverTimestamp(),
      lastReadAt: serverTimestamp(),
      muted: false,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const peer of uniquePeers) {
      const wrappedPeer = await wrapRoomKeyForMember(roomKey, myPrivKey, peer.publicKeyJwk);
      batch.set(doc(db, 'chats', chatId, 'members', peer.uid), {
        uid: peer.uid,
        role: 'member',
        wrappedKeyCiphertext: wrappedPeer.wrappedKeyCiphertext,
        wrappedKeyIv: wrappedPeer.wrappedKeyIv,
        wrappedByUid: myIdentity.uid,
        wrappedByPubKey: myIdentity.publicKeyJwk,
        keyVersion: 1,
        lastDeliveredAt: serverTimestamp(),
        lastReadAt: serverTimestamp(),
        muted: false,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    await cacheRoomKeyLocally(myIdentity.uid, chatId, 1, roomKey);
    return chatId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, chatPath);
  }
}

export async function sendEncryptedMessage(params: {
  chatId: string;
  senderId: string;
  roomKey: CryptoKey;
  keyVersion: number;
  type: MessageType;
  payload: DecryptedMessagePayload;
  attachmentBytes?: Uint8Array;
  replyToId?: string;
  currentStats: { bytesSent: number; bytesSaved: number };
}): Promise<{ messageId: string; bytesSentDelta: number; bytesSavedDelta: number }> {
  const {
    chatId,
    senderId,
    roomKey,
    keyVersion,
    type,
    payload,
    attachmentBytes,
    replyToId = '',
    currentStats,
  } = params;

  const messageId = `msg_${crypto.randomUUID().replace(/-/g, '')}`;
  const attachmentBaseId = attachmentBytes ? `att_${crypto.randomUUID().replace(/-/g, '')}` : '';
  const path = `chats/${chatId}/messages/${messageId}`;

  if (attachmentBytes && attachmentBytes.byteLength > MAX_MULTI_CHUNK_FILE_BYTES) {
    throw new Error('Encrypted attachment exceeds the 8 MB limit.');
  }

  try {
    const chunks = attachmentBytes ? splitBytesIntoChunks(attachmentBytes, CHUNK_BYTE_SIZE) : [];
    const chunkIds =
      chunks.length > 1 ? chunks.map((_, idx) => `${attachmentBaseId}_${idx}`) : undefined;

    const finalPayload: DecryptedMessagePayload = chunkIds
      ? { ...payload, chunkIds }
      : payload;

    const encryptedMsg = await encryptJsonPayload(roomKey, finalPayload);
    const previewText =
      type === 'text' || type === 'system'
        ? finalPayload.text.slice(0, 120)
        : type === 'voice'
        ? 'Voice message'
        : type === 'image'
        ? 'Encrypted photo'
        : type === 'video'
        ? 'Encrypted video'
        : type === 'app'
        ? finalPayload.fileName || 'Encrypted application'
        : finalPayload.fileName || 'Encrypted file';
    const encryptedPreview = await encryptJsonPayload(roomKey, { preview: previewText });

    const batch = writeBatch(db);
    let bytesSentDelta = encryptedMsg.ciphertext.length;
    const bytesSavedDelta =
      finalPayload.originalBytes &&
      finalPayload.compressedBytes &&
      finalPayload.originalBytes > finalPayload.compressedBytes
        ? finalPayload.originalBytes - finalPayload.compressedBytes
        : 0;

    if (chunks.length === 1 && attachmentBaseId) {
      const encryptedAtt = await encryptBytesToBase64(roomKey, chunks[0]);
      bytesSentDelta += encryptedAtt.ciphertext.length;
      batch.set(doc(db, 'chats', chatId, 'attachments', attachmentBaseId), {
        id: attachmentBaseId,
        senderId,
        ciphertext: encryptedAtt.ciphertext,
        iv: encryptedAtt.iv,
        keyVersion,
        byteLength: chunks[0].byteLength,
        createdAt: serverTimestamp(),
      });
    } else if (chunks.length > 1 && chunkIds) {
      for (let i = 0; i < chunks.length; i++) {
        const chunkDocId = chunkIds[i];
        const encryptedAtt = await encryptBytesToBase64(roomKey, chunks[i]);
        bytesSentDelta += encryptedAtt.ciphertext.length;
        batch.set(doc(db, 'chats', chatId, 'attachments', chunkDocId), {
          id: chunkDocId,
          senderId,
          ciphertext: encryptedAtt.ciphertext,
          iv: encryptedAtt.iv,
          keyVersion,
          byteLength: chunks[i].byteLength,
          createdAt: serverTimestamp(),
        });
      }
    }

    batch.set(doc(db, 'chats', chatId, 'messages', messageId), {
      id: messageId,
      senderId,
      type,
      ciphertext: encryptedMsg.ciphertext.slice(0, 24000),
      iv: encryptedMsg.iv,
      keyVersion,
      attachmentId: attachmentBaseId,
      replyToId,
      createdAt: serverTimestamp(),
    });

    batch.update(doc(db, 'chats', chatId), {
      lastMessageType: type,
      lastMessageSenderId: senderId,
      lastMessageCiphertext: encryptedPreview.ciphertext.slice(0, 4096),
      lastMessageIv: encryptedPreview.iv,
      lastMessageKeyVersion: keyVersion,
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    // Update user usage telemetry asynchronously
    updateUserSettings(senderId, {
      bytesSent: currentStats.bytesSent + bytesSentDelta,
      bytesSaved: currentStats.bytesSaved + bytesSavedDelta,
    }).catch(() => {});

    return { messageId, bytesSentDelta, bytesSavedDelta };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchAndDecryptAttachment(
  chatId: string,
  attachmentId: string,
  roomKey: CryptoKey,
  chunkIds?: string[]
): Promise<Uint8Array> {
  const path = `chats/${chatId}/attachments/${attachmentId}`;
  try {
    if (chunkIds && chunkIds.length > 0) {
      const decryptedChunks = await Promise.all(
        chunkIds.map(async (chunkId) => {
          const snap = await getDoc(doc(db, 'chats', chatId, 'attachments', chunkId));
          if (!snap.exists()) {
            throw new Error('Encrypted attachment chunk not found.');
          }
          const data = snap.data() as ChatAttachmentDoc;
          return await decryptBase64ToBytes(roomKey, data.ciphertext, data.iv);
        })
      );
      return concatByteChunks(decryptedChunks);
    }

    const snap = await getDoc(doc(db, 'chats', chatId, 'attachments', attachmentId));
    if (!snap.exists()) {
      throw new Error('Encrypted attachment not found.');
    }
    const data = snap.data() as ChatAttachmentDoc;
    return await decryptBase64ToBytes(roomKey, data.ciphertext, data.iv);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function markMemberReceipts(
  chatId: string,
  uid: string,
  markRead: boolean
): Promise<void> {
  const path = `chats/${chatId}/members/${uid}`;
  try {
    const payload: Record<string, unknown> = {
      lastDeliveredAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (markRead) {
      payload.lastReadAt = serverTimestamp();
    }
    await updateDoc(doc(db, 'chats', chatId, 'members', uid), payload);
  } catch {
    // Silent catch for race conditions during membership removal
  }
}

export async function toggleChatMute(
  chatId: string,
  uid: string,
  muted: boolean
): Promise<void> {
  const path = `chats/${chatId}/members/${uid}`;
  try {
    await updateDoc(doc(db, 'chats', chatId, 'members', uid), {
      muted,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateGroupMetadata(
  chatId: string,
  name: string,
  description: string
): Promise<void> {
  const path = `chats/${chatId}`;
  try {
    await updateDoc(doc(db, 'chats', chatId), {
      name: name.trim().slice(0, 80),
      description: description.trim().slice(0, 240),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addMemberToGroup(
  chat: Chat,
  myIdentity: IdentityKeyRecord,
  currentRoomKey: CryptoKey,
  newPeer: UserPublic
): Promise<void> {
  if (chat.memberUids.includes(newPeer.uid) || chat.memberUids.length >= 25) return;
  const path = `chats/${chat.id}`;
  try {
    const myPrivKey = await importPrivateKey(myIdentity.privateKeyJwk);
    const wrapped = await wrapRoomKeyForMember(currentRoomKey, myPrivKey, newPeer.publicKeyJwk);
    const batch = writeBatch(db);
    batch.update(doc(db, 'chats', chat.id), {
      memberUids: [...chat.memberUids, newPeer.uid],
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'chats', chat.id, 'members', newPeer.uid), {
      uid: newPeer.uid,
      role: 'member',
      wrappedKeyCiphertext: wrapped.wrappedKeyCiphertext,
      wrappedKeyIv: wrapped.wrappedKeyIv,
      wrappedByUid: myIdentity.uid,
      wrappedByPubKey: myIdentity.publicKeyJwk,
      keyVersion: chat.keyVersion,
      lastDeliveredAt: serverTimestamp(),
      lastReadAt: serverTimestamp(),
      muted: false,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeGroupMemberAndRotateKey(
  chat: Chat,
  myIdentity: IdentityKeyRecord,
  removeUid: string,
  directoryByUid: Record<string, UserPublic>
): Promise<void> {
  const path = `chats/${chat.id}`;
  try {
    const remainingUids = chat.memberUids.filter((u) => u !== removeUid);
    const remainingAdmins = chat.adminUids.filter((u) => u !== removeUid);
    const nextVersion = chat.keyVersion + 1;
    const myPrivKey = await importPrivateKey(myIdentity.privateKeyJwk);
    const nextRoomKey = await generateRoomKey();

    const batch = writeBatch(db);
    batch.update(doc(db, 'chats', chat.id), {
      memberUids: remainingUids,
      adminUids: remainingAdmins.length > 0 ? remainingAdmins : [myIdentity.uid],
      keyVersion: nextVersion,
      updatedAt: serverTimestamp(),
    });

    batch.delete(doc(db, 'chats', chat.id, 'members', removeUid));

    for (const uid of remainingUids) {
      const pubKeyJwk: PublicKeyJwk | undefined =
        uid === myIdentity.uid ? myIdentity.publicKeyJwk : directoryByUid[uid]?.publicKeyJwk;
      if (!pubKeyJwk) continue;
      const wrapped = await wrapRoomKeyForMember(nextRoomKey, myPrivKey, pubKeyJwk);
      batch.update(doc(db, 'chats', chat.id, 'members', uid), {
        wrappedKeyCiphertext: wrapped.wrappedKeyCiphertext,
        wrappedKeyIv: wrapped.wrappedKeyIv,
        wrappedByUid: myIdentity.uid,
        wrappedByPubKey: myIdentity.publicKeyJwk,
        keyVersion: nextVersion,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    await cacheRoomKeyLocally(myIdentity.uid, chat.id, nextVersion, nextRoomKey);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleGroupAdminRole(
  chat: Chat,
  targetUid: string,
  makeAdmin: boolean
): Promise<void> {
  const path = `chats/${chat.id}`;
  try {
    const nextAdmins = makeAdmin
      ? Array.from(new Set([...chat.adminUids, targetUid]))
      : chat.adminUids.filter((id) => id !== targetUid);
    if (nextAdmins.length === 0) return;

    const batch = writeBatch(db);
    batch.update(doc(db, 'chats', chat.id), {
      adminUids: nextAdmins,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'chats', chat.id, 'members', targetUid), {
      role: makeAdmin ? 'admin' : 'member',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function leaveGroupChat(chat: Chat, myUid: string): Promise<void> {
  const path = `chats/${chat.id}`;
  try {
    const nextMembers = chat.memberUids.filter((id) => id !== myUid);
    const nextAdmins = chat.adminUids.filter((id) => id !== myUid);
    if (nextMembers.length === 0 || (chat.adminUids.includes(myUid) && nextAdmins.length === 0)) {
      throw new Error('Assign another admin before leaving this group.');
    }
    const batch = writeBatch(db);
    batch.update(doc(db, 'chats', chat.id), {
      memberUids: nextMembers,
      adminUids: nextAdmins,
      updatedAt: serverTimestamp(),
    });
    batch.delete(doc(db, 'chats', chat.id, 'members', myUid));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteEncryptedMessage(
  chatId: string,
  messageId: string,
  attachmentId?: string,
  chunkIds?: string[]
): Promise<void> {
  const path = `chats/${chatId}/messages/${messageId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'chats', chatId, 'messages', messageId));
    if (chunkIds && chunkIds.length > 0) {
      for (const cid of chunkIds) {
        batch.delete(doc(db, 'chats', chatId, 'attachments', cid));
      }
    } else if (attachmentId) {
      batch.delete(doc(db, 'chats', chatId, 'attachments', attachmentId));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createEncryptedCloudBackup(
  uid: string,
  passphrase: string,
  identity: IdentityKeyRecord,
  messageCount: number
): Promise<UserPrivateBackup> {
  const path = `users/${uid}/private/backup`;
  try {
    const roomKeys = await exportAllCachedRoomKeys(uid);
    const payload = {
      version: 1,
      createdAt: Date.now(),
      identity,
      roomKeys,
    };
    const encrypted = await encryptBackupWithPassphrase(passphrase, payload);
    if (encrypted.ciphertext.length > 480000) {
      throw new Error('Encrypted backup payload exceeds cloud limit.');
    }
    const backupDoc = {
      uid,
      salt: encrypted.salt,
      iv: encrypted.iv,
      ciphertext: encrypted.ciphertext,
      messageCount,
      backupSizeBytes: encrypted.backupSizeBytes,
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'users', uid, 'private', 'backup'), backupDoc);
    return { ...backupDoc, updatedAt: null };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function restoreEncryptedCloudBackup(
  uid: string,
  passphrase: string,
  backupDoc: UserPrivateBackup
): Promise<{ identity: IdentityKeyRecord; restoredRoomKeys: number }> {
  const decrypted = await decryptBackupWithPassphrase<{
    version: number;
    identity: IdentityKeyRecord;
    roomKeys: Record<string, string>;
  }>(passphrase, backupDoc.salt, backupDoc.iv, backupDoc.ciphertext);

  if (!decrypted.identity || decrypted.identity.uid !== uid) {
    throw new Error('Backup identity mismatch.');
  }

  await saveLocalIdentityKey(decrypted.identity);
  if (decrypted.roomKeys) {
    await importCachedRoomKeys(uid, decrypted.roomKeys);
  }

  // Ensure public key matches restored identity
  await updateDoc(doc(db, 'users_public', uid), {
    publicKeyJwk: decrypted.identity.publicKeyJwk,
    keyFingerprint: decrypted.identity.fingerprint,
    updatedAt: serverTimestamp(),
  });

  return {
    identity: decrypted.identity,
    restoredRoomKeys: Object.keys(decrypted.roomKeys || {}).length,
  };
}

export function getPublicContactsQuery(limitCount = 50) {
  return query(
    collection(db, 'users_public'),
    where('discoverable', '==', true),
    limit(limitCount)
  );
}

export function getMyChatsQuery(uid: string, limitCount = 40) {
  return query(
    collection(db, 'chats'),
    where('memberUids', 'array-contains', uid),
    limit(limitCount)
  );
}

export function getSyncedContactsQuery(uid: string, limitCount = 100) {
  return query(
    collection(db, 'users', uid, 'contacts'),
    where('uid', '==', uid),
    limit(limitCount)
  );
}

export async function syncPhoneContacts(
  uid: string,
  entries: Array<{ name: string; phoneNumber: string }>
): Promise<{ syncedCount: number; matchedCount: number }> {
  const path = `users/${uid}/contacts`;
  const normalizedItems: Array<{
    id: string;
    name: string;
    phoneNumber: string;
    phoneHash: string;
  }> = [];
  const seenHashes = new Set<string>();

  for (const entry of entries) {
    const normalized = normalizePhoneNumber(entry.phoneNumber);
    if (!normalized) continue;
    const phoneHash = await computePhoneHash(normalized);
    if (!phoneHash || seenHashes.has(phoneHash)) continue;
    seenHashes.add(phoneHash);
    normalizedItems.push({
      id: `ct_${phoneHash.slice(0, 32)}`,
      name: (entry.name.trim() || normalized).slice(0, 80),
      phoneNumber: normalized.slice(0, 32),
      phoneHash,
    });
  }

  if (normalizedItems.length === 0) {
    return { syncedCount: 0, matchedCount: 0 };
  }

  // Lookup matching users in batches of 10 via privacy-preserving phoneHash
  const matchedByHash = new Map<string, string>();
  const hashes = normalizedItems.map((i) => i.phoneHash);
  for (let i = 0; i < hashes.length; i += 10) {
    const chunk = hashes.slice(i, i + 10);
    try {
      const q = query(
        collection(db, 'users_public'),
        where('discoverable', '==', true),
        where('phoneHash', 'in', chunk),
        limit(10)
      );
      const snap = await getDocs(q);
      snap.docs.forEach((d) => {
        const u = d.data() as UserPublic;
        if (u.uid !== uid && u.phoneHash) {
          matchedByHash.set(u.phoneHash, u.uid);
        }
      });
    } catch {
      // Continue syncing contacts even if lookup fails
    }
  }

  try {
    let matchedCount = 0;
    for (let i = 0; i < normalizedItems.length; i += 200) {
      const batch = writeBatch(db);
      const chunk = normalizedItems.slice(i, i + 200);
      for (const item of chunk) {
        const matchedUid = matchedByHash.get(item.phoneHash) || '';
        if (matchedUid) matchedCount += 1;
        batch.set(doc(db, 'users', uid, 'contacts', item.id), {
          id: item.id,
          uid,
          name: item.name,
          phoneNumber: item.phoneNumber,
          phoneHash: item.phoneHash,
          matchedUid,
          updatedAt: serverTimestamp(),
        } as unknown as SyncedContact);
      }
      await batch.commit();
    }
    return { syncedCount: normalizedItems.length, matchedCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteSyncedContact(uid: string, contactId: string): Promise<void> {
  const path = `users/${uid}/contacts/${contactId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'contacts', contactId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

