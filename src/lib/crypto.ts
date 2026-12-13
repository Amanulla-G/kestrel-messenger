import type { IdentityKeyRecord, PublicKeyJwk } from '../types';

const DB_NAME = 'kestrel_e2ee_keystore';
const STORE_IDENTITY = 'identity_keys';
const STORE_VAULT = 'vault_keys';
const STORE_ROOM_KEYS = 'room_keys';
const DB_VERSION = 2;
const VAULT_MASTER_ID = 'device_master_aes_gcm';

interface SealedBlob {
  ciphertext: string;
  iv: string;
}

interface StoredIdentityEntry {
  uid: string;
  sealed?: SealedBlob;
  // Legacy unsealed fields kept optional strictly for seamless in-place migration
  publicKeyJwk?: PublicKeyJwk;
  privateKeyJwk?: JsonWebKey;
  fingerprint?: string;
  createdAt?: number;
}

interface StoredRoomKeyEntry {
  id: string;
  uid: string;
  sealed: SealedBlob;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function openKeyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_IDENTITY)) {
        db.createObjectStore(STORE_IDENTITY, { keyPath: 'uid' });
      }
      if (!db.objectStoreNames.contains(STORE_VAULT)) {
        db.createObjectStore(STORE_VAULT, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_ROOM_KEYS)) {
        const roomStore = db.createObjectStore(STORE_ROOM_KEYS, { keyPath: 'id' });
        roomStore.createIndex('uid', 'uid', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let cachedVaultKey: CryptoKey | null = null;

async function getOrCreateVaultMasterKey(): Promise<CryptoKey> {
  if (cachedVaultKey) return cachedVaultKey;
  const db = await openKeyDb();

  const existing = await new Promise<CryptoKey | null>((resolve, reject) => {
    const tx = db.transaction(STORE_VAULT, 'readonly');
    const store = tx.objectStore(STORE_VAULT);
    const req = store.get(VAULT_MASTER_ID);
    req.onsuccess = () => {
      const row = req.result as { id: string; key: CryptoKey } | undefined;
      resolve(row?.key || null);
    };
    req.onerror = () => reject(req.error);
  });

  if (existing) {
    cachedVaultKey = existing;
    return existing;
  }

  // Non-extractable AES-256-GCM key stored as an opaque CryptoKey handle in IndexedDB
  const newKey = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_VAULT, 'readwrite');
    const store = tx.objectStore(STORE_VAULT);
    const req = store.put({ id: VAULT_MASTER_ID, key: newKey });
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });

  cachedVaultKey = newKey;
  return newKey;
}

async function sealWithVaultKey(data: unknown): Promise<SealedBlob> {
  const vaultKey = await getOrCreateVaultMasterKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, vaultKey, encoded);
  return {
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    iv: bytesToBase64(iv),
  };
}

async function unsealWithVaultKey<T>(sealed: SealedBlob): Promise<T> {
  const vaultKey = await getOrCreateVaultMasterKey();
  const iv = base64ToBytes(sealed.iv);
  const ciphertext = base64ToBytes(sealed.ciphertext);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    vaultKey,
    ciphertext.buffer as ArrayBuffer
  );
  return JSON.parse(new TextDecoder().decode(decrypted)) as T;
}

export async function loadLocalIdentityKey(uid: string): Promise<IdentityKeyRecord | null> {
  try {
    const db = await openKeyDb();
    const entry = await new Promise<StoredIdentityEntry | null>((resolve, reject) => {
      const tx = db.transaction(STORE_IDENTITY, 'readonly');
      const store = tx.objectStore(STORE_IDENTITY);
      const req = store.get(uid);
      req.onsuccess = () => resolve((req.result as StoredIdentityEntry) || null);
      req.onerror = () => reject(req.error);
    });

    if (entry?.sealed) {
      return await unsealWithVaultKey<IdentityKeyRecord>(entry.sealed);
    }

    // Migrate legacy plaintext IndexedDB entry to sealed vault storage
    if (entry && entry.privateKeyJwk && entry.publicKeyJwk && entry.fingerprint) {
      const migrated: IdentityKeyRecord = {
        uid: entry.uid,
        publicKeyJwk: entry.publicKeyJwk,
        privateKeyJwk: entry.privateKeyJwk,
        fingerprint: entry.fingerprint,
        createdAt: entry.createdAt || Date.now(),
      };
      await saveLocalIdentityKey(migrated);
      try {
        localStorage.removeItem(`kestrel_id_${uid}`);
      } catch {
        // Ignore cleanup failures
      }
      return migrated;
    }

    // Migrate legacy localStorage entry if present, then scrub it immediately
    const legacyRaw = localStorage.getItem(`kestrel_id_${uid}`);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw) as IdentityKeyRecord;
      await saveLocalIdentityKey(parsed);
      localStorage.removeItem(`kestrel_id_${uid}`);
      return parsed;
    }

    return null;
  } catch {
    return null;
  }
}

export async function saveLocalIdentityKey(record: IdentityKeyRecord): Promise<void> {
  const sealed = await sealWithVaultKey(record);
  const db = await openKeyDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_IDENTITY, 'readwrite');
    const store = tx.objectStore(STORE_IDENTITY);
    const req = store.put({ uid: record.uid, sealed } satisfies StoredIdentityEntry);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
  try {
    localStorage.removeItem(`kestrel_id_${record.uid}`);
  } catch {
    // Ensure legacy plaintext key is removed from localStorage
  }
}

export async function saveSealedRoomKey(
  id: string,
  uid: string,
  roomKeyJwk: JsonWebKey
): Promise<void> {
  const sealed = await sealWithVaultKey(roomKeyJwk);
  const db = await openKeyDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_ROOM_KEYS, 'readwrite');
    const store = tx.objectStore(STORE_ROOM_KEYS);
    const req = store.put({ id, uid, sealed } satisfies StoredRoomKeyEntry);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function loadSealedRoomKey(id: string): Promise<JsonWebKey | null> {
  try {
    const db = await openKeyDb();
    const entry = await new Promise<StoredRoomKeyEntry | null>((resolve, reject) => {
      const tx = db.transaction(STORE_ROOM_KEYS, 'readonly');
      const store = tx.objectStore(STORE_ROOM_KEYS);
      const req = store.get(id);
      req.onsuccess = () => resolve((req.result as StoredRoomKeyEntry) || null);
      req.onerror = () => reject(req.error);
    });
    if (!entry?.sealed) return null;
    return await unsealWithVaultKey<JsonWebKey>(entry.sealed);
  } catch {
    return null;
  }
}

export async function loadAllSealedRoomKeysForUser(uid: string): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  try {
    const db = await openKeyDb();
    const rows = await new Promise<StoredRoomKeyEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE_ROOM_KEYS, 'readonly');
      const store = tx.objectStore(STORE_ROOM_KEYS);
      const idx = store.index('uid');
      const req = idx.getAll(uid);
      req.onsuccess = () => resolve((req.result as StoredRoomKeyEntry[]) || []);
      req.onerror = () => reject(req.error);
    });

    for (const row of rows) {
      try {
        const jwk = await unsealWithVaultKey<JsonWebKey>(row.sealed);
        result[row.id] = JSON.stringify(jwk);
      } catch {
        // Skip unreadable entry
      }
    }
  } catch {
    // Ignore DB errors
  }
  return result;
}

export async function computeKeyFingerprint(jwk: PublicKeyJwk): Promise<string> {
  const canonical = `${jwk.kty}:${jwk.crv}:${jwk.x}:${jwk.y}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  const bytes = new Uint8Array(digest);
  const blocks: string[] = [];
  for (let i = 0; i < 24; i += 2) {
    const num = ((bytes[i] << 8) | bytes[i + 1]) % 100000;
    blocks.push(num.toString().padStart(5, '0'));
  }
  return blocks.join(' ');
}

export async function generateIdentityKeyPair(uid: string): Promise<IdentityKeyRecord> {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey', 'deriveBits']
  );

  const rawPub = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const privateKeyJwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey);

  const publicKeyJwk: PublicKeyJwk = {
    kty: rawPub.kty || 'EC',
    crv: rawPub.crv || 'P-256',
    x: rawPub.x || '',
    y: rawPub.y || '',
  };

  const fingerprint = await computeKeyFingerprint(publicKeyJwk);
  const record: IdentityKeyRecord = {
    uid,
    publicKeyJwk,
    privateKeyJwk,
    fingerprint,
    createdAt: Date.now(),
  };

  await saveLocalIdentityKey(record);
  return record;
}

export async function importPrivateKey(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveKey', 'deriveBits']
  );
}

export async function importPublicKey(jwk: PublicKeyJwk): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'jwk',
    { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, ext: true },
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    []
  );
}

export async function generateRoomKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);
}

async function deriveSharedAesKey(
  myPrivateKey: CryptoKey,
  peerPublicKey: CryptoKey
): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(
    { name: 'ECDH', public: peerPublicKey },
    myPrivateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function wrapRoomKeyForMember(
  roomKey: CryptoKey,
  myPrivateKey: CryptoKey,
  memberPublicKeyJwk: PublicKeyJwk
): Promise<{ wrappedKeyCiphertext: string; wrappedKeyIv: string }> {
  const memberPub = await importPublicKey(memberPublicKeyJwk);
  const sharedKey = await deriveSharedAesKey(myPrivateKey, memberPub);
  const rawRoomKey = await crypto.subtle.exportKey('raw', roomKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    sharedKey,
    rawRoomKey
  );
  return {
    wrappedKeyCiphertext: bytesToBase64(new Uint8Array(encrypted)),
    wrappedKeyIv: bytesToBase64(iv),
  };
}

export async function unwrapRoomKeyFromMember(
  wrappedKeyCiphertext: string,
  wrappedKeyIv: string,
  myPrivateKey: CryptoKey,
  senderPublicKeyJwk: PublicKeyJwk
): Promise<CryptoKey> {
  const senderPub = await importPublicKey(senderPublicKeyJwk);
  const sharedKey = await deriveSharedAesKey(myPrivateKey, senderPub);
  const iv = base64ToBytes(wrappedKeyIv);
  const ciphertext = base64ToBytes(wrappedKeyCiphertext);
  const rawKey = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    sharedKey,
    ciphertext.buffer as ArrayBuffer
  );
  return crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptJsonPayload(
  roomKey: CryptoKey,
  data: unknown
): Promise<{ ciphertext: string; iv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, roomKey, encoded);
  return {
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    iv: bytesToBase64(iv),
  };
}

export async function decryptJsonPayload<T>(
  roomKey: CryptoKey,
  ciphertextB64: string,
  ivB64: string
): Promise<T> {
  const iv = base64ToBytes(ivB64);
  const ciphertext = base64ToBytes(ciphertextB64);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    roomKey,
    ciphertext.buffer as ArrayBuffer
  );
  return JSON.parse(new TextDecoder().decode(decrypted)) as T;
}

export async function encryptBytesToBase64(
  roomKey: CryptoKey,
  bytes: Uint8Array
): Promise<{ ciphertext: string; iv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    roomKey,
    bytes.buffer as ArrayBuffer
  );
  return {
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    iv: bytesToBase64(iv),
  };
}

export async function decryptBase64ToBytes(
  roomKey: CryptoKey,
  ciphertextB64: string,
  ivB64: string
): Promise<Uint8Array> {
  const iv = base64ToBytes(ivB64);
  const ciphertext = base64ToBytes(ciphertextB64);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    roomKey,
    ciphertext.buffer as ArrayBuffer
  );
  return new Uint8Array(decrypted);
}

async function deriveBackupKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt.buffer as ArrayBuffer,
      iterations: 100000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptBackupWithPassphrase(
  passphrase: string,
  backupData: unknown
): Promise<{ salt: string; iv: string; ciphertext: string; backupSizeBytes: number }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveBackupKey(passphrase, salt);
  const encoded = new TextEncoder().encode(JSON.stringify(backupData));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  const ciphertext = bytesToBase64(new Uint8Array(encrypted));
  return {
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext,
    backupSizeBytes: ciphertext.length,
  };
}

export async function decryptBackupWithPassphrase<T>(
  passphrase: string,
  saltB64: string,
  ivB64: string,
  ciphertextB64: string
): Promise<T> {
  const salt = base64ToBytes(saltB64);
  const iv = base64ToBytes(ivB64);
  const ciphertext = base64ToBytes(ciphertextB64);
  const key = await deriveBackupKey(passphrase, salt);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    key,
    ciphertext.buffer as ArrayBuffer
  );
  return JSON.parse(new TextDecoder().decode(decrypted)) as T;
}

export async function computeCombinedSafetyNumber(
  fpA: string,
  fpB: string
): Promise<string> {
  const sorted = [fpA, fpB].sort().join('|');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sorted));
  const bytes = new Uint8Array(digest);
  const blocks: string[] = [];
  for (let i = 0; i < 24; i += 2) {
    const num = ((bytes[i] << 8) | bytes[i + 1]) % 100000;
    blocks.push(num.toString().padStart(5, '0'));
  }
  return blocks.join(' ');
}

export function normalizePhoneNumber(raw: string): string {
  const cleaned = raw.trim().replace(/[^\d+]/g, '');
  if (!cleaned) return '';
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length < 7) return '';
  if (cleaned.startsWith('+')) {
    return `+${digits}`;
  }
  return digits.length === 10 ? `+1${digits}` : `+${digits}`;
}

export async function computePhoneHash(rawPhone: string): Promise<string> {
  const normalized = normalizePhoneNumber(rawPhone);
  if (!normalized) return '';
  const input = `kestrel_phone_v1:${normalized}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
