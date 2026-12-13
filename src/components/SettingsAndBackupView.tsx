import React, { useRef, useState } from 'react';
import {
  BatteryCharging,
  Bell,
  Camera,
  CheckCircle2,
  Cloud,
  Download,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  Monitor,
  Moon,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  Wifi,
} from 'lucide-react';
import type {
  IdentityKeyRecord,
  ThemeMode,
  UserPrivateBackup,
  UserPrivateInfo,
  UserPublic,
} from '../types';
import {
  type AppSecurityConfig,
  maskEmail,
  maskPhoneNumber,
} from '../lib/appLock';
import { compressAvatarFile, formatBytes } from '../lib/media';
import { Avatar } from './Avatar';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsAndBackupViewProps {
  publicProfile: UserPublic;
  privateInfo: UserPrivateInfo;
  identity: IdentityKeyRecord;
  remoteBackup: UserPrivateBackup | null;
  totalMessagesCount: number;
  securityConfig: AppSecurityConfig;
  onUpdateProfile: (
    displayName: string,
    about: string,
    photoURL: string,
    phoneNumber: string
  ) => Promise<void>;
  onUpdateSettings: (
    updates: Partial<
      Pick<
        UserPrivateInfo,
        'lowDataMode' | 'batterySaver' | 'readReceipts' | 'notificationsEnabled' | 'theme'
      >
    >
  ) => Promise<void>;
  onUpdateDiscoverable: (discoverable: boolean) => Promise<void>;
  onSetPasscode: (currentPasscode: string, newPasscode: string) => Promise<void>;
  onDisablePasscode: (currentPasscode: string) => Promise<void>;
  onUpdateSecurityConfig: (
    updates: Partial<
      Pick<AppSecurityConfig, 'autoLockMinutes' | 'blurOnSwitch' | 'hideNotificationPreviews'>
    >
  ) => Promise<void>;
  onLockNow: () => void;
  onRequestNotifications: () => Promise<void>;
  onOpenPermissionsModal: () => void;
  onCreateBackup: (passphrase: string) => Promise<void>;
  onRestoreBackup: (passphrase: string) => Promise<number>;
  onSignOut: () => Promise<void>;
}

export const SettingsAndBackupView: React.FC<SettingsAndBackupViewProps> = ({
  publicProfile,
  privateInfo,
  identity,
  remoteBackup,
  totalMessagesCount,
  securityConfig,
  onUpdateProfile,
  onUpdateSettings,
  onUpdateDiscoverable,
  onSetPasscode,
  onDisablePasscode,
  onUpdateSecurityConfig,
  onLockNow,
  onRequestNotifications,
  onOpenPermissionsModal,
  onCreateBackup,
  onRestoreBackup,
  onSignOut,
}) => {
  const [displayName, setDisplayName] = useState(publicProfile.displayName);
  const [about, setAbout] = useState(publicProfile.about);
  const [photoURL, setPhotoURL] = useState(publicProfile.photoURL);
  const [phoneNumber, setPhoneNumber] = useState(privateInfo.phoneNumber || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);
  const [profileErrorMsg, setProfileErrorMsg] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);

  // Privacy masking & App Lock form state
  const [revealEmail, setRevealEmail] = useState(false);
  const [revealPhone, setRevealPhone] = useState(!privateInfo.phoneNumber);
  const [currentPasscode, setCurrentPasscode] = useState('');
  const [newPasscode, setNewPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [passcodeBusy, setPasscodeBusy] = useState(false);
  const [passcodeMsg, setPasscodeMsg] = useState<string | null>(null);
  const [passcodeError, setPasscodeError] = useState<string | null>(null);

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProfileErrorMsg(null);
    setProfileSavedMsg(null);
    try {
      const compressedDataUrl = await compressAvatarFile(file);
      setPhotoURL(compressedDataUrl);
      setSavingProfile(true);
      await onUpdateProfile(displayName, about, compressedDataUrl, phoneNumber);
      setProfileSavedMsg('Profile picture updated.');
    } catch (err) {
      setProfileErrorMsg(
        err instanceof Error ? err.message : 'Unable to process profile picture.'
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setPhotoURL('');
    setSavingProfile(true);
    setProfileErrorMsg(null);
    try {
      await onUpdateProfile(displayName, about, '', phoneNumber);
      setProfileSavedMsg('Profile picture removed.');
    } catch (err) {
      setProfileErrorMsg(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileErrorMsg(null);
    setProfileSavedMsg(null);
    try {
      await onUpdateProfile(displayName, about, photoURL, phoneNumber);
      setProfileSavedMsg('Profile, tagline, and contact number saved.');
    } catch (err) {
      setProfileErrorMsg(err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleBackupNow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (backupPassphrase.length < 6) {
      setBackupError('Use a passphrase of at least 6 characters.');
      return;
    }
    setBackupBusy(true);
    setBackupError(null);
    setBackupMessage(null);
    try {
      await onCreateBackup(backupPassphrase);
      setBackupMessage('Encrypted backup saved to cloud.');
      setBackupPassphrase('');
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Cloud backup failed.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreNow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restorePassphrase) return;
    setBackupBusy(true);
    setBackupError(null);
    setBackupMessage(null);
    try {
      const count = await onRestoreBackup(restorePassphrase);
      setBackupMessage(`Restored encrypted backup and ${count} conversations.`);
      setRestorePassphrase('');
    } catch {
      setBackupError('Incorrect passphrase or corrupted backup.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleSavePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasscodeError(null);
    setPasscodeMsg(null);
    if (newPasscode.length < 4 || newPasscode.length > 32) {
      setPasscodeError('Passcode must be between 4 and 32 characters.');
      return;
    }
    if (newPasscode !== confirmPasscode) {
      setPasscodeError('Passcodes do not match.');
      return;
    }
    setPasscodeBusy(true);
    try {
      await onSetPasscode(currentPasscode, newPasscode);
      setCurrentPasscode('');
      setNewPasscode('');
      setConfirmPasscode('');
      setPasscodeMsg('Chat protection passcode saved.');
    } catch (err) {
      setPasscodeError(err instanceof Error ? err.message : 'Unable to save passcode.');
    } finally {
      setPasscodeBusy(false);
    }
  };

  const handleDisablePasscodeClick = async () => {
    setPasscodeError(null);
    setPasscodeMsg(null);
    if (!currentPasscode) {
      setPasscodeError('Enter your current passcode to disable App Lock.');
      return;
    }
    setPasscodeBusy(true);
    try {
      await onDisablePasscode(currentPasscode);
      setCurrentPasscode('');
      setNewPasscode('');
      setConfirmPasscode('');
      setPasscodeMsg('App Lock passcode disabled.');
    } catch (err) {
      setPasscodeError(err instanceof Error ? err.message : 'Incorrect current passcode.');
    } finally {
      setPasscodeBusy(false);
    }
  };

  const handleDownloadLocalBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      version: 2,
      remoteBackupMeta: remoteBackup
        ? {
            salt: remoteBackup.salt,
            iv: remoteBackup.iv,
            ciphertext: remoteBackup.ciphertext,
          }
        : null,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `orvia-encrypted-backup-${identity.uid.slice(0, 8)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#F5F7F6] dark:bg-[#080B0D] p-4 sm:p-8 pb-24 md:pb-8">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold font-display tracking-tight text-zinc-900 dark:text-zinc-100">
              Settings & Privacy
            </h1>
            <div className="mt-0.5 flex items-center gap-2 text-sm text-zinc-500 dark:text-zinc-400">
              <span>{revealEmail ? privateInfo.email : maskEmail(privateInfo.email)}</span>
              <button
                type="button"
                onClick={() => setRevealEmail((v) => !v)}
                aria-label={revealEmail ? 'Hide email address' : 'Reveal email address'}
                className="p-1.5 rounded-lg hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 transition-colors"
              >
                {revealEmail ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <PWAInstallButton />
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0F1418] px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors min-h-[44px]"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {/* Profile Picture, Tagline & Phone Number */}
        <section className="rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-[#0F1418] p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5 pb-5 border-b border-zinc-100 dark:border-zinc-800/80">
            <Avatar name={displayName} photoURL={photoURL} size="xl" />
            <div className="space-y-2">
              <h2 className="text-base font-semibold font-display text-zinc-900 dark:text-zinc-100">
                Profile Photo & Tagline
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Uploaded photos are center-cropped and compressed on your device for fast low-data loading.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  disabled={savingProfile}
                  className="inline-flex items-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white px-4 py-2 text-xs font-semibold transition-colors min-h-[44px]"
                >
                  <Camera className="w-4 h-4" />
                  <span>Upload Photo</span>
                </button>
                {photoURL && (
                  <button
                    type="button"
                    onClick={handleRemoveAvatar}
                    disabled={savingProfile}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors min-h-[44px]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </button>
                )}
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarFileChange}
                  className="hidden"
                />
              </div>
            </div>
          </div>

          {profileSavedMsg && (
            <div className="rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-900 px-3.5 py-2.5 text-xs text-teal-800 dark:text-teal-300">
              {profileSavedMsg}
            </div>
          )}
          {profileErrorMsg && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {profileErrorMsg}
            </div>
          )}

          <form onSubmit={handleSaveProfile} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                Display Name
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={80}
                required
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#161D22] px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-700/30 dark:focus:ring-teal-500/30 min-h-[44px]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Phone Number (Protected)
                </label>
                {privateInfo.phoneNumber && (
                  <button
                    type="button"
                    onClick={() => setRevealPhone((v) => !v)}
                    className="text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline"
                  >
                    {revealPhone ? 'Hide' : 'Edit / Reveal'}
                  </button>
                )}
              </div>
              {revealPhone ? (
                <input
                  type="tel"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder="+1 555 234 5678"
                  maxLength={32}
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#161D22] px-3.5 py-2.5 text-sm font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-700/30 dark:focus:ring-teal-500/30 min-h-[44px]"
                />
              ) : (
                <div className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#161D22] px-3.5 py-2.5 text-sm font-mono tabular-nums text-zinc-500 dark:text-zinc-400 min-h-[44px] flex items-center">
                  {maskPhoneNumber(privateInfo.phoneNumber)}
                </div>
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                Tagline / About
              </label>
              <input
                type="text"
                value={about}
                onChange={(e) => setAbout(e.target.value)}
                placeholder="Write a short tagline..."
                maxLength={160}
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#161D22] px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-700/30 dark:focus:ring-teal-500/30 min-h-[44px]"
              />
              <p className="mt-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                Your phone number stays private and is only matched via a one-way cryptographic hash.
              </p>
            </div>

            <div className="sm:col-span-2 flex justify-end">
              <button
                type="submit"
                disabled={savingProfile}
                className="rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-60 px-5 py-2.5 text-xs font-semibold text-white transition-colors min-h-[44px]"
              >
                {savingProfile ? 'Saving...' : 'Save Profile'}
              </button>
            </div>
          </form>
        </section>

        {/* Chat Protection & App Lock */}
        <section className="rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-[#0F1418] p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
              <div>
                <h2 className="text-base font-semibold font-display text-zinc-900 dark:text-zinc-100">
                  Chat Protection & App Lock
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Lock your workspace and sensitive chats behind a passcode, blur screens in the background, and hide sensitive previews.
                </p>
              </div>
            </div>
            {securityConfig.passcodeEnabled && (
              <button
                type="button"
                onClick={onLockNow}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white px-4 py-2 text-xs font-semibold transition-colors min-h-[44px]"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Lock Now</span>
              </button>
            )}
          </div>

          {passcodeMsg && (
            <div className="rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-900 px-3.5 py-2.5 text-xs text-teal-800 dark:text-teal-300">
              {passcodeMsg}
            </div>
          )}
          {passcodeError && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {passcodeError}
            </div>
          )}

          <form onSubmit={handleSavePasscode} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {securityConfig.passcodeEnabled && (
              <input
                type="password"
                value={currentPasscode}
                onChange={(e) => setCurrentPasscode(e.target.value)}
                placeholder="Current passcode"
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#161D22] px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-700/30 dark:focus:ring-teal-500/30 min-h-[44px]"
              />
            )}
            <input
              type="password"
              value={newPasscode}
              onChange={(e) => setNewPasscode(e.target.value)}
              placeholder={securityConfig.passcodeEnabled ? 'New passcode (min 4)' : 'Set passcode (min 4)'}
              maxLength={32}
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#161D22] px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-700/30 dark:focus:ring-teal-500/30 min-h-[44px]"
            />
            <input
              type="password"
              value={confirmPasscode}
              onChange={(e) => setConfirmPasscode(e.target.value)}
              placeholder="Confirm passcode"
              maxLength={32}
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#161D22] px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-700/30 dark:focus:ring-teal-500/30 min-h-[44px]"
            />
            <div className="sm:col-span-3 flex flex-wrap items-center justify-end gap-2">
              {securityConfig.passcodeEnabled && (
                <button
                  type="button"
                  onClick={handleDisablePasscodeClick}
                  disabled={passcodeBusy}
                  className="rounded-xl border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 px-4 py-2 text-xs font-semibold transition-colors min-h-[44px]"
                >
                  Disable App Lock
                </button>
              )}
              <button
                type="submit"
                disabled={passcodeBusy || !newPasscode}
                className="rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold transition-colors min-h-[44px]"
              >
                {securityConfig.passcodeEnabled ? 'Update Passcode' : 'Enable App Lock'}
              </button>
            </div>
          </form>

          <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80 border-t border-zinc-100 dark:border-zinc-800/80 pt-2">
            {securityConfig.passcodeEnabled && (
              <div className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Auto-Lock Inactivity Timer
                  </div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">
                    Automatically require your passcode when idle.
                  </div>
                </div>
                <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-[#161D22]">
                  {([1, 5, 15, 0] as const).map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => onUpdateSecurityConfig({ autoLockMinutes: mins })}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold tabular-nums min-h-[38px] transition-colors ${
                        securityConfig.autoLockMinutes === mins
                          ? 'bg-white dark:bg-[#0F1418] text-zinc-900 dark:text-zinc-100 shadow-xs'
                          : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      {mins === 0 ? 'Manual' : `${mins}m`}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="py-3.5 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Background Privacy Shield
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">
                  Hide conversations immediately whenever you switch tabs or minimize the app.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={securityConfig.blurOnSwitch}
                onClick={() =>
                  onUpdateSecurityConfig({ blurOnSwitch: !securityConfig.blurOnSwitch })
                }
                className={`w-12 h-7 rounded-full transition-colors p-1 shrink-0 ${
                  securityConfig.blurOnSwitch
                    ? 'bg-teal-700 dark:bg-teal-600'
                    : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                    securityConfig.blurOnSwitch ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="py-3.5 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Hide Notification Previews
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">
                  Suppress sender names and message snippets on lock-screen alerts.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={securityConfig.hideNotificationPreviews}
                onClick={() =>
                  onUpdateSecurityConfig({
                    hideNotificationPreviews: !securityConfig.hideNotificationPreviews,
                  })
                }
                className={`w-12 h-7 rounded-full transition-colors p-1 shrink-0 ${
                  securityConfig.hideNotificationPreviews
                    ? 'bg-teal-700 dark:bg-teal-600'
                    : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                    securityConfig.hideNotificationPreviews ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="pt-3.5 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Directory Visibility
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">
                  Allow other Orvia users to discover your profile in the public contacts list.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={publicProfile.discoverable}
                onClick={() => onUpdateDiscoverable(!publicProfile.discoverable)}
                className={`w-12 h-7 rounded-full transition-colors p-1 shrink-0 ${
                  publicProfile.discoverable
                    ? 'bg-teal-700 dark:bg-teal-600'
                    : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                    publicProfile.discoverable ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>
        </section>

        {/* Appearance & Theme */}
        <section className="rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-[#0F1418] p-5 sm:p-6 space-y-4">
          <h2 className="text-base font-semibold font-display text-zinc-900 dark:text-zinc-100">
            Appearance
          </h2>
          <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-zinc-100 dark:bg-[#161D22]">
            {(
              [
                { id: 'system', label: 'System', icon: Monitor },
                { id: 'light', label: 'Light', icon: Sun },
                { id: 'dark', label: 'Dark', icon: Moon },
              ] as { id: ThemeMode; label: string; icon: React.ComponentType<{ className?: string }> }[]
            ).map((opt) => {
              const Icon = opt.icon;
              const active = privateInfo.theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSettings({ theme: opt.id })}
                  className={`flex items-center justify-center gap-2 py-2.5 rounded-lg text-xs font-semibold transition-colors min-h-[44px] ${
                    active
                      ? 'bg-white dark:bg-[#0F1418] text-zinc-900 dark:text-zinc-100 shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Privacy, Data Saver & Battery */}
        <section className="rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-[#0F1418] divide-y divide-zinc-100 dark:divide-zinc-800/80 overflow-hidden">
          <div className="p-5 sm:p-6 flex items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Eye className="w-5 h-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Read Receipts
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Send and view read checkmarks in 1:1 and group chats.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={privateInfo.readReceipts}
              onClick={() => onUpdateSettings({ readReceipts: !privateInfo.readReceipts })}
              className={`w-12 h-7 rounded-full transition-colors p-1 shrink-0 ${
                privateInfo.readReceipts
                  ? 'bg-teal-700 dark:bg-teal-600'
                  : 'bg-zinc-300 dark:bg-zinc-700'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                  privateInfo.readReceipts ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="p-5 sm:p-6 flex items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Wifi className="w-5 h-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Low Data Mode
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Compresses photos to 840p WebP, lowers voice bitrate to 16 kbps, and defers media download until tapped.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={privateInfo.lowDataMode}
              onClick={() => onUpdateSettings({ lowDataMode: !privateInfo.lowDataMode })}
              className={`w-12 h-7 rounded-full transition-colors p-1 shrink-0 ${
                privateInfo.lowDataMode
                  ? 'bg-teal-700 dark:bg-teal-600'
                  : 'bg-zinc-300 dark:bg-zinc-700'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                  privateInfo.lowDataMode ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="p-5 sm:p-6 flex items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <BatteryCharging className="w-5 h-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Battery Saver
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Disables decorative motion and detaches inactive chat streams to minimize CPU wakeups.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={privateInfo.batterySaver}
              onClick={() => onUpdateSettings({ batterySaver: !privateInfo.batterySaver })}
              className={`w-12 h-7 rounded-full transition-colors p-1 shrink-0 ${
                privateInfo.batterySaver
                  ? 'bg-teal-700 dark:bg-teal-600'
                  : 'bg-zinc-300 dark:bg-zinc-700'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                  privateInfo.batterySaver ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="p-5 sm:p-6 flex items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Bell className="w-5 h-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Push Notifications
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Alert via system notifications and audio chime when new encrypted messages arrive.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onRequestNotifications}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold min-h-[44px] shrink-0 transition-colors ${
                privateInfo.notificationsEnabled
                  ? 'bg-teal-700/10 dark:bg-teal-500/15 text-teal-700 dark:text-teal-400'
                  : 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white'
              }`}
            >
              {privateInfo.notificationsEnabled ? 'Enabled' : 'Enable Alerts'}
            </button>
          </div>

          <div className="p-5 sm:p-6 flex items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Smartphone className="w-5 h-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Mobile Sync & Media Permissions
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Manage camera, microphone, photos, videos, documents, and mobile app sharing access.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenPermissionsModal}
              className="px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 text-xs font-semibold text-zinc-700 dark:text-zinc-200 transition-colors min-h-[44px] shrink-0"
            >
              Manage Access
            </button>
          </div>

          <div className="p-5 sm:p-6 grid grid-cols-3 gap-4 text-center bg-zinc-50/70 dark:bg-[#161D22]/60">
            <div>
              <div className="text-xs text-zinc-500 dark:text-zinc-400">Encrypted Sent</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatBytes(privateInfo.bytesSent)}
              </div>
            </div>
            <div>
              <div className="text-xs text-zinc-500 dark:text-zinc-400">Data Saved</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400">
                {formatBytes(privateInfo.bytesSaved)}
              </div>
            </div>
            <div>
              <div className="text-xs text-zinc-500 dark:text-zinc-400">Loaded Chats</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                {totalMessagesCount} msgs
              </div>
            </div>
          </div>
        </section>

        {/* Encrypted Cloud Backup */}
        <section className="rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-[#0F1418] p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <Cloud className="w-5 h-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
              <div>
                <h2 className="text-base font-semibold font-display text-zinc-900 dark:text-zinc-100">
                  Encrypted Cloud Backup
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Passphrase-encrypted on your device before cloud upload.
                </p>
              </div>
            </div>

            {remoteBackup && (
              <button
                type="button"
                onClick={handleDownloadLocalBackup}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800/80 transition-colors min-h-[44px]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export File</span>
              </button>
            )}
          </div>

          {remoteBackup && (
            <div className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300 border-y border-zinc-100 dark:border-zinc-800/80 py-2.5 tabular-nums">
              <CheckCircle2 className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <span>
                Cloud backup stored · {formatBytes(remoteBackup.backupSizeBytes)} ·{' '}
                {remoteBackup.messageCount} messages indexed
              </span>
            </div>
          )}

          {backupMessage && (
            <div className="rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-900 px-3.5 py-2.5 text-xs text-teal-800 dark:text-teal-300">
              {backupMessage}
            </div>
          )}
          {backupError && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {backupError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <form onSubmit={handleBackupNow} className="space-y-2.5">
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300">
                Create / Update Cloud Backup
              </label>
              <input
                type="password"
                value={backupPassphrase}
                onChange={(e) => setBackupPassphrase(e.target.value)}
                placeholder="Backup passphrase (min 6 chars)"
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#161D22] px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-700/30 dark:focus:ring-teal-500/30 min-h-[44px]"
              />
              <button
                type="submit"
                disabled={backupBusy || backupPassphrase.length < 6}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 px-4 py-2.5 text-xs font-semibold text-white transition-colors min-h-[44px]"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{backupBusy ? 'Encrypting...' : 'Back Up Now'}</span>
              </button>
            </form>

            <form onSubmit={handleRestoreNow} className="space-y-2.5">
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300">
                Restore from Cloud Backup
              </label>
              <input
                type="password"
                value={restorePassphrase}
                onChange={(e) => setRestorePassphrase(e.target.value)}
                placeholder="Enter backup passphrase"
                disabled={!remoteBackup}
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#161D22] px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-700/30 dark:focus:ring-teal-500/30 min-h-[44px] disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={backupBusy || !remoteBackup || !restorePassphrase}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/80 disabled:opacity-50 px-4 py-2.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200 transition-colors min-h-[44px]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Restore Backup</span>
              </button>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
};
