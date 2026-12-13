export type PermissionStatusValue = 'granted' | 'denied' | 'prompt' | 'unsupported';

export interface MobilePermissionsSnapshot {
  camera: PermissionStatusValue;
  microphone: PermissionStatusValue;
  notifications: PermissionStatusValue;
  persistentStorage: PermissionStatusValue;
  contactsSyncSupported: boolean;
  shareSheetSupported: boolean;
}

interface NavigatorWithExtras extends Navigator {
  contacts?: {
    select: (
      properties: string[],
      options?: { multiple?: boolean }
    ) => Promise<Array<{ name?: string[]; tel?: string[] }>>;
  };
}

async function queryBrowserPermission(name: 'camera' | 'microphone' | 'notifications'): Promise<PermissionStatusValue> {
  if (typeof navigator === 'undefined') return 'unsupported';
  if (name === 'notifications') {
    if (typeof Notification === 'undefined') return 'unsupported';
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';
    return 'prompt';
  }

  if (!navigator.mediaDevices?.getUserMedia) return 'unsupported';
  if (navigator.permissions?.query) {
    try {
      const status = await navigator.permissions.query({
        name: name as PermissionName,
      });
      if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
        return status.state;
      }
    } catch {
      // Safari / iOS does not expose camera/microphone in navigator.permissions.query
    }
  }
  return 'prompt';
}

export async function getMobilePermissionsSnapshot(): Promise<MobilePermissionsSnapshot> {
  const nav = (typeof navigator !== 'undefined' ? navigator : undefined) as
    | NavigatorWithExtras
    | undefined;

  const [camera, microphone, notifications] = await Promise.all([
    queryBrowserPermission('camera'),
    queryBrowserPermission('microphone'),
    queryBrowserPermission('notifications'),
  ]);

  let persistentStorage: PermissionStatusValue = 'unsupported';
  if (nav?.storage?.persisted) {
    try {
      const persisted = await nav.storage.persisted();
      persistentStorage = persisted ? 'granted' : 'prompt';
    } catch {
      persistentStorage = 'prompt';
    }
  }

  return {
    camera,
    microphone,
    notifications,
    persistentStorage,
    contactsSyncSupported: Boolean(nav?.contacts?.select),
    shareSheetSupported: typeof nav?.share === 'function',
  };
}

export async function requestMicrophonePermission(): Promise<PermissionStatusValue> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'unsupported';
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    return 'granted';
  } catch (err) {
    if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
      return 'denied';
    }
    return 'denied';
  }
}

export async function requestCameraPermission(): Promise<PermissionStatusValue> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'unsupported';
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    stream.getTracks().forEach((t) => t.stop());
    return 'granted';
  } catch {
    return 'denied';
  }
}

export async function requestCameraAndMicPermissions(): Promise<{
  camera: PermissionStatusValue;
  microphone: PermissionStatusValue;
}> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return { camera: 'unsupported', microphone: 'unsupported' };
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    stream.getTracks().forEach((t) => t.stop());
    return { camera: 'granted', microphone: 'granted' };
  } catch {
    const [camera, microphone] = await Promise.all([
      requestCameraPermission(),
      requestMicrophonePermission(),
    ]);
    return { camera, microphone };
  }
}

export async function requestNotificationsPermission(): Promise<PermissionStatusValue> {
  if (typeof Notification === 'undefined') return 'unsupported';
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') return 'granted';
    if (result === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'denied';
  }
}

export async function requestPersistentStoragePermission(): Promise<PermissionStatusValue> {
  const nav = (typeof navigator !== 'undefined' ? navigator : undefined) as
    | NavigatorWithExtras
    | undefined;
  if (!nav?.storage?.persist) return 'unsupported';
  try {
    const granted = await nav.storage.persist();
    return granted ? 'granted' : 'prompt';
  } catch {
    return 'prompt';
  }
}
