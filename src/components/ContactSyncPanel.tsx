import React, { useRef, useState } from 'react';
import { Check, Copy, Phone, RefreshCw, Smartphone, Trash2, Upload, UserPlus } from 'lucide-react';
import { parseVCardContacts } from '../lib/media';
import type { SyncedContact, UserPublic } from '../types';
import { Avatar } from './Avatar';

interface ContactSyncPanelProps {
  myPhoneNumber: string;
  syncedContacts: SyncedContact[];
  directoryByUid: Record<string, UserPublic>;
  onSyncEntries: (entries: Array<{ name: string; phoneNumber: string }>) => Promise<{
    syncedCount: number;
    matchedCount: number;
  }>;
  onDeleteSyncedContact: (contactId: string) => Promise<void>;
  onStartChat: (user: UserPublic) => Promise<void>;
  onOpenSettingsForPhone: () => void;
  onOpenPermissionsModal?: () => void;
}

interface NavigatorWithContacts extends Navigator {
  contacts?: {
    select: (
      properties: string[],
      options?: { multiple?: boolean }
    ) => Promise<Array<{ name?: string[]; tel?: string[] }>>;
  };
}

export const ContactSyncPanel: React.FC<ContactSyncPanelProps> = ({
  myPhoneNumber,
  syncedContacts,
  directoryByUid,
  onSyncEntries,
  onDeleteSyncedContact,
  onStartChat,
  onOpenSettingsForPhone,
  onOpenPermissionsModal,
}) => {
  const [nameInput, setNameInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const vcfInputRef = useRef<HTMLInputElement | null>(null);

  const supportsNativePicker =
    typeof navigator !== 'undefined' &&
    Boolean((navigator as NavigatorWithContacts).contacts?.select);

  const handleNativePicker = async () => {
    const nav = navigator as NavigatorWithContacts;
    if (!nav.contacts?.select) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const picked = await nav.contacts.select(['name', 'tel'], { multiple: true });
      const entries: Array<{ name: string; phoneNumber: string }> = [];
      for (const item of picked) {
        const contactName = item.name?.[0] || 'Contact';
        for (const tel of item.tel || []) {
          entries.push({ name: contactName, phoneNumber: tel });
        }
      }
      if (entries.length > 0) {
        const res = await onSyncEntries(entries);
        setStatusMsg(
          `Synced ${res.syncedCount} numbers · ${res.matchedCount} matched on Orvia.`
        );
      }
    } catch {
      setErrorMsg('Device contact picker was cancelled or unavailable on this browser.');
    } finally {
      setBusy(false);
    }
  };

  const handleVcfImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const text = await file.text();
      const entries = parseVCardContacts(text);
      if (entries.length === 0) {
        setErrorMsg('No phone numbers found in that vCard file.');
      } else {
        const res = await onSyncEntries(entries);
        setStatusMsg(
          `Imported ${res.syncedCount} numbers · ${res.matchedCount} matched on Orvia.`
        );
      }
    } catch {
      setErrorMsg('Could not parse vCard (.vcf) file.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameInput.trim() || !phoneInput.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await onSyncEntries([
        { name: nameInput.trim(), phoneNumber: phoneInput.trim() },
      ]);
      if (res.syncedCount === 0) {
        setErrorMsg('Enter a valid phone number (at least 7 digits).');
      } else {
        setStatusMsg(
          res.matchedCount > 0
            ? 'Contact synced and matched on Orvia!'
            : 'Contact synced. You will see them here once they register this number.'
        );
        setNameInput('');
        setPhoneInput('');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to sync contact.');
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshMatches = async () => {
    if (syncedContacts.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await onSyncEntries(
        syncedContacts.map((c) => ({ name: c.name, phoneNumber: c.phoneNumber }))
      );
      setStatusMsg(`Refreshed ${res.syncedCount} contacts · ${res.matchedCount} on Orvia.`);
    } finally {
      setBusy(false);
    }
  };

  const handleCopyInvite = async (contactId: string) => {
    try {
      await navigator.clipboard.writeText(
        `Join me on Orvia Messenger for end-to-end encrypted chat: ${window.location.origin}`
      );
      setCopiedId(contactId);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="space-y-4 p-3">
      {!myPhoneNumber && (
        <div className="rounded-2xl border border-teal-700/20 dark:border-teal-500/25 bg-teal-50/70 dark:bg-teal-950/30 p-3.5 space-y-2">
          <div className="text-xs font-semibold text-teal-800 dark:text-teal-300">
            Link your phone number for contact discovery
          </div>
          <p className="text-xs text-teal-700/90 dark:text-teal-400/90 leading-relaxed">
            Your number is SHA-256 hashed locally so friends with your number can find you without exposing your raw digits.
          </p>
          <button
            type="button"
            onClick={onOpenSettingsForPhone}
            className="text-xs font-semibold text-teal-700 dark:text-teal-300 underline min-h-[36px]"
          >
            Add my phone number in Settings
          </button>
        </div>
      )}

      {/* Sync Actions */}
      <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#161D22] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">
            Sync Contact Numbers
          </span>
          <div className="flex items-center gap-3">
            {onOpenPermissionsModal && (
              <button
                type="button"
                onClick={onOpenPermissionsModal}
                className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline min-h-[36px]"
              >
                Permissions
              </button>
            )}
            {syncedContacts.length > 0 && (
              <button
                type="button"
                onClick={handleRefreshMatches}
                disabled={busy}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline min-h-[36px]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                <span>Re-check</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {supportsNativePicker && (
            <button
              type="button"
              onClick={handleNativePicker}
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white px-3 py-2 text-xs font-semibold transition-colors min-h-[44px]"
            >
              <Smartphone className="w-4 h-4 shrink-0" />
              <span>Device Contacts</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => vcfInputRef.current?.click()}
            disabled={busy}
            className={`inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0F1418] hover:bg-zinc-100 dark:hover:bg-zinc-800/80 text-zinc-800 dark:text-zinc-200 px-3 py-2 text-xs font-semibold transition-colors min-h-[44px] ${
              !supportsNativePicker ? 'sm:col-span-2' : ''
            }`}
          >
            <Upload className="w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400" />
            <span>Import vCard (.vcf)</span>
          </button>
          <input
            ref={vcfInputRef}
            type="file"
            accept=".vcf,text/vcard,text/x-vcard"
            onChange={handleVcfImport}
            className="hidden"
          />
        </div>

        <form onSubmit={handleAddSingle} className="space-y-2 pt-1">
          <div className="grid grid-cols-1 gap-2">
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Contact name"
              maxLength={80}
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0F1418] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-700/30 dark:focus:ring-teal-500/30 min-h-[44px]"
            />
            <div className="flex gap-2">
              <input
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="+1 555 234 5678"
                maxLength={32}
                className="flex-1 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0F1418] px-3 py-2 text-xs font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-700/30 dark:focus:ring-teal-500/30 min-h-[44px]"
              />
              <button
                type="submit"
                disabled={busy || !nameInput.trim() || !phoneInput.trim()}
                aria-label="Sync contact number"
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 text-white px-3.5 py-2 text-xs font-semibold transition-colors min-h-[44px] shrink-0"
              >
                <UserPlus className="w-4 h-4" />
                <span>Add</span>
              </button>
            </div>
          </div>
        </form>

        {statusMsg && (
          <div className="text-xs text-teal-700 dark:text-teal-400">{statusMsg}</div>
        )}
        {errorMsg && (
          <div className="text-xs text-rose-600 dark:text-rose-400">{errorMsg}</div>
        )}
      </div>

      {/* Synced Contacts List */}
      {syncedContacts.length > 0 && (
        <div className="space-y-1.5">
          <div className="px-1 text-xs font-semibold text-zinc-500 dark:text-zinc-400 tabular-nums">
            Synced Numbers ({syncedContacts.length})
          </div>
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 overflow-hidden bg-white dark:bg-[#0F1418]">
            {syncedContacts.map((sc) => {
              const matchedUser = sc.matchedUid ? directoryByUid[sc.matchedUid] : undefined;
              return (
                <div
                  key={sc.id}
                  className="flex items-center justify-between gap-2 px-3 py-2.5 min-h-[58px]"
                >
                  <button
                    type="button"
                    disabled={!matchedUser}
                    onClick={() => matchedUser && onStartChat(matchedUser)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left disabled:cursor-default"
                  >
                    <Avatar
                      name={matchedUser?.displayName || sc.name}
                      photoURL={matchedUser?.photoURL}
                      isOnline={Boolean(matchedUser)}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {sc.name}
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate flex items-center gap-1">
                        <Phone className="w-3 h-3 shrink-0" />
                        <span className="font-mono tabular-nums">{sc.phoneNumber}</span>
                        {matchedUser && (
                          <span className="text-teal-700 dark:text-teal-400 font-sans font-medium">
                            · On Orvia
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {!matchedUser && (
                      <button
                        type="button"
                        onClick={() => handleCopyInvite(sc.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 min-h-[40px]"
                      >
                        {copiedId === sc.id ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Invite</span>
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteSyncedContact(sc.id)}
                      aria-label="Remove synced contact"
                      className="p-2 rounded-lg text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 min-h-[40px] min-w-[40px] flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
