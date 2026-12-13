const SEC_DB_NAME = 'orvia_security_vault';
const SEC_STORE_NAME = 'lock_config';
const SEC_DB_VERSION = 1;
const PBKDF2_ITERATIONS = 210000;

export interface AppSecurityConfig {
  uid: string;
  passcodeEnabled: boolean;
  salt: string;
  verifierHash: string;
  autoLockMinutes: 0 | 1 | 5 | 15;
  blurOnSwitch: boolean;
  hideNotificationPreviews: boolean;
  lockedChatIds: string[];
  failedAttempts: number;
  lockoutUntil: number;
  permissionsPrompted?: boolean;
}

export function getDefaultSecurityConfig(uid: string): AppSecurityConfig {
  return {
    uid,
    passcodeEnabled: false,
    salt: '',
    verifierHash: '',
    autoLockMinutes: 5,
    blurOnSwitch: true,
    hideNotificationPreviews: true,
    lockedChatIds: [],
    failedAttempts: 0,
    lockoutUntil: 0,
    permissionsPrompted: false,
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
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

function openSecDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SEC_DB_NAME, SEC_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SEC_STORE_NAME)) {
        db.createObjectStore(SEC_STORE_NAME, { keyPath: 'uid' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadSecurityConfig(uid: string): Promise<AppSecurityConfig> {
  try {
    const db = await openSecDb();
    const record = await new Promise<AppSecurityConfig | null>((resolve, reject) => {
      const tx = db.transaction(SEC_STORE_NAME, 'readonly');
      const store = tx.objectStore(SEC_STORE_NAME);
      const req = store.get(uid);
      req.onsuccess = () => resolve((req.result as AppSecurityConfig) || null);
      req.onerror = () => reject(req.error);
    });
    if (!record) return getDefaultSecurityConfig(uid);
    return {
      ...getDefaultSecurityConfig(uid),
      ...record,
    };
  } catch {
    return getDefaultSecurityConfig(uid);
  }
}

export async function saveSecurityConfig(config: AppSecurityConfig): Promise<void> {
  try {
    const db = await openSecDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SEC_STORE_NAME, 'readwrite');
      const store = tx.objectStore(SEC_STORE_NAME);
      const req = store.put(config);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Ignore restricted storage errors
  }
}

async function derivePasscodeHash(passcode: string, salt: Uint8Array): Promise<Uint8Array> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passcode),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt.buffer as ArrayBuffer,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );
  return new Uint8Array(bits);
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function createPasscodeVerifier(
  passcode: string
): Promise<{ salt: string; verifierHash: string }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePasscodeHash(passcode, salt);
  return {
    salt: bytesToBase64(salt),
    verifierHash: bytesToBase64(hash),
  };
}

export async function verifyPasscode(
  passcode: string,
  saltB64: string,
  expectedHashB64: string
): Promise<boolean> {
  if (!passcode || !saltB64 || !expectedHashB64) return false;
  try {
    const salt = base64ToBytes(saltB64);
    const expected = base64ToBytes(expectedHashB64);
    const derived = await derivePasscodeHash(passcode, salt);
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function maskEmail(email: string): string {
  if (!email) return 'Hidden';
  const [local, domain] = email.split('@');
  if (!domain) return '••••••';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${'•'.repeat(Math.max(3, local.length - visible.length))}@${domain}`;
}

export function maskPhoneNumber(phone: string): string {
  if (!phone) return '';
  if (phone.length <= 4) return '••••';
  return `${'•'.repeat(Math.max(4, phone.length - 4))}${phone.slice(-4)}`;
}
