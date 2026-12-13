import React, { useEffect, useState } from 'react';
import {
  Bell,
  Camera,
  CheckCircle2,
  FolderOpen,
  HardDrive,
  Mic,
  ShieldCheck,
  Smartphone,
  X,
  XCircle,
} from 'lucide-react';
import {
  getMobilePermissionsSnapshot,
  type MobilePermissionsSnapshot,
  type PermissionStatusValue,
  requestCameraAndMicPermissions,
  requestCameraPermission,
  requestMicrophonePermission,
  requestNotificationsPermission,
  requestPersistentStoragePermission,
} from '../lib/permissions';

interface MobilePermissionsModalProps {
  onClose: () => void;
  onNotificationsGranted?: () => Promise<void>;
  onOpenContactSync?: () => void;
}

export const MobilePermissionsModal: React.FC<MobilePermissionsModalProps> = ({
  onClose,
  onNotificationsGranted,
  onOpenContactSync,
}) => {
  const [snapshot, setSnapshot] = useState<MobilePermissionsSnapshot | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const refresh = async () => {
    const snap = await getMobilePermissionsSnapshot();
    setSnapshot(snap);
  };

  useEffect(() => {
    refresh();
  }, []);

  const handleRequestCamera = async () => {
    setBusyKey('camera');
    setFeedback(null);
    const status = await requestCameraPermission();
    await refresh();
    if (status === 'denied') {
      setFeedback('Camera access was blocked. Allow camera access in your mobile browser or site settings.');
    }
    setBusyKey(null);
  };

  const handleRequestMic = async () => {
    setBusyKey('microphone');
    setFeedback(null);
    const status = await requestMicrophonePermission();
    await refresh();
    if (status === 'denied') {
      setFeedback('Microphone access was blocked. Allow microphone access in your mobile browser or site settings.');
    }
    setBusyKey(null);
  };

  const handleRequestNotifications = async () => {
    setBusyKey('notifications');
    setFeedback(null);
    const status = await requestNotificationsPermission();
    if (status === 'granted' && onNotificationsGranted) {
      await onNotificationsGranted();
    }
    await refresh();
    if (status === 'denied') {
      setFeedback('Notifications were blocked. Enable notifications in your browser site permissions.');
    }
    setBusyKey(null);
  };

  const handleRequestStorage = async () => {
    setBusyKey('storage');
    setFeedback(null);
    await requestPersistentStoragePermission();
    await refresh();
    setBusyKey(null);
  };

  const handleGrantAll = async () => {
    setBusyKey('all');
    setFeedback(null);
    await requestCameraAndMicPermissions();
    const notif = await requestNotificationsPermission();
    if (notif === 'granted' && onNotificationsGranted) {
      await onNotificationsGranted();
    }
    await requestPersistentStoragePermission();
    await refresh();
    setFeedback('Mobile sharing and device permissions updated.');
    setBusyKey(null);
  };

  const renderStatus = (status: PermissionStatusValue) => {
    if (status === 'granted') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400 shrink-0">
          <CheckCircle2 className="w-4 h-4" />
          <span>Allowed</span>
        </span>
      );
    }
    if (status === 'denied') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 dark:text-rose-400 shrink-0">
          <XCircle className="w-4 h-4" />
          <span>Blocked</span>
        </span>
      );
    }
    if (status === 'unsupported') {
      return (
        <span className="text-xs font-medium text-zinc-400 dark:text-zinc-500 shrink-0">
          On Demand
        </span>
      );
    }
    return null;
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0F1418] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-3 mb-1 sm:hidden shrink-0" />
        <div className="px-5 py-3.5 sm:py-4 border-b border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-teal-700/10 dark:bg-teal-500/15 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold font-display text-zinc-900 dark:text-zinc-100">
                Mobile Sync & Media Access
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Grant permissions so Orvia can capture, encrypt, and sync across your device.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close permissions dialog"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-3 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800/80">
          {feedback && (
            <div className="my-2 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-900 px-3.5 py-2.5 text-xs text-teal-800 dark:text-teal-300">
              {feedback}
            </div>
          )}

          {/* Camera & Video */}
          <div className="flex items-center justify-between gap-3 py-3.5">
            <div className="flex items-start gap-3 min-w-0">
              <Camera className="w-5 h-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Camera & Video Capture
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Take photos and record encrypted videos directly in chat.
                </p>
              </div>
            </div>
            {snapshot && snapshot.camera === 'granted' ? (
              renderStatus('granted')
            ) : (
              <button
                type="button"
                onClick={handleRequestCamera}
                disabled={busyKey !== null}
                className="rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold transition-colors min-h-[44px] shrink-0"
              >
                {snapshot?.camera === 'denied' ? 'Retry' : 'Allow'}
              </button>
            )}
          </div>

          {/* Microphone & Voice Notes */}
          <div className="flex items-center justify-between gap-3 py-3.5">
            <div className="flex items-start gap-3 min-w-0">
              <Mic className="w-5 h-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Microphone & Voice Notes
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Record end-to-end encrypted voice notes and video audio.
                </p>
              </div>
            </div>
            {snapshot && snapshot.microphone === 'granted' ? (
              renderStatus('granted')
            ) : (
              <button
                type="button"
                onClick={handleRequestMic}
                disabled={busyKey !== null}
                className="rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold transition-colors min-h-[44px] shrink-0"
              >
                {snapshot?.microphone === 'denied' ? 'Retry' : 'Allow'}
              </button>
            )}
          </div>

          {/* Push Notifications */}
          <div className="flex items-center justify-between gap-3 py-3.5">
            <div className="flex items-start gap-3 min-w-0">
              <Bell className="w-5 h-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Notifications & Mobile Alerts
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Receive real-time alerts for new encrypted messages.
                </p>
              </div>
            </div>
            {snapshot && snapshot.notifications === 'granted' ? (
              renderStatus('granted')
            ) : snapshot?.notifications === 'unsupported' ? (
              renderStatus('unsupported')
            ) : (
              <button
                type="button"
                onClick={handleRequestNotifications}
                disabled={busyKey !== null}
                className="rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold transition-colors min-h-[44px] shrink-0"
              >
                Allow
              </button>
            )}
          </div>

          {/* Photos, Videos, Documents & Apps Access */}
          <div className="flex items-center justify-between gap-3 py-3.5">
            <div className="flex items-start gap-3 min-w-0">
              <FolderOpen className="w-5 h-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Photos, Videos, Docs & Applications
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Your device opens the secure OS picker whenever you attach files or .apk/.ipa packages (up to 8 MB).
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400 shrink-0">
              <CheckCircle2 className="w-4 h-4" />
              <span>Ready</span>
            </span>
          </div>

          {/* Persistent Offline Vault Storage */}
          <div className="flex items-center justify-between gap-3 py-3.5">
            <div className="flex items-start gap-3 min-w-0">
              <HardDrive className="w-5 h-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Offline Vault Persistence
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Prevents your mobile browser from clearing sealed encryption keys when storage is low.
                </p>
              </div>
            </div>
            {snapshot?.persistentStorage === 'granted' ? (
              renderStatus('granted')
            ) : snapshot?.persistentStorage === 'unsupported' ? (
              renderStatus('unsupported')
            ) : (
              <button
                type="button"
                onClick={handleRequestStorage}
                disabled={busyKey !== null}
                className="rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 px-3.5 py-2 text-xs font-semibold transition-colors min-h-[44px] shrink-0"
              >
                Enable
              </button>
            )}
          </div>

          {/* Mobile Contacts Sync */}
          {onOpenContactSync && (
            <div className="flex items-center justify-between gap-3 py-3.5">
              <div className="flex items-start gap-3 min-w-0">
                <ShieldCheck className="w-5 h-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Mobile Address Book Sync
                  </div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Sync phone numbers privately via device contacts or vCard (.vcf).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenContactSync();
                }}
                className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#161D22] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 px-3.5 py-2 text-xs font-semibold transition-colors min-h-[44px] shrink-0"
              >
                Sync Now
              </button>
            </div>
          )}
        </div>

        <div className="px-5 py-4 border-t border-zinc-200/80 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 bg-zinc-50/70 dark:bg-[#161D22]/60 pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0F1418] px-4 py-2.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors min-h-[44px]"
          >
            Continue
          </button>
          <button
            type="button"
            onClick={handleGrantAll}
            disabled={busyKey !== null}
            className="rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 text-white px-5 py-2.5 text-xs font-semibold transition-colors min-h-[44px]"
          >
            {busyKey === 'all' ? 'Requesting Access...' : 'Grant Recommended Access'}
          </button>
        </div>
      </div>
    </div>
  );
};
