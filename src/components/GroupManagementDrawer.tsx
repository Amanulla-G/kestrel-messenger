import React, { useEffect, useState } from 'react';
import {
  Bell,
  BellOff,
  Check,
  Lock,
  LogOut,
  ShieldCheck,
  Unlock,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { Chat, ChatMember, IdentityKeyRecord, UserPublic } from '../types';
import { Avatar } from './Avatar';

interface GroupManagementDrawerProps {
  chat: Chat;
  members: ChatMember[];
  directoryByUid: Record<string, UserPublic>;
  allContacts: UserPublic[];
  myIdentity: IdentityKeyRecord;
  isMuted: boolean;
  isChatLocked: boolean;
  passcodeEnabled: boolean;
  onToggleChatLock: () => void;
  onClose: () => void;
  onToggleMute: () => Promise<void>;
  onUpdateGroup: (name: string, description: string) => Promise<void>;
  onAddMember: (peer: UserPublic) => Promise<void>;
  onRemoveMember: (uid: string) => Promise<void>;
  onToggleAdmin: (uid: string, makeAdmin: boolean) => Promise<void>;
  onLeaveGroup: () => Promise<void>;
}

export const GroupManagementDrawer: React.FC<GroupManagementDrawerProps> = ({
  chat,
  members: _members,
  directoryByUid,
  allContacts,
  myIdentity,
  isMuted,
  isChatLocked,
  passcodeEnabled,
  onToggleChatLock,
  onClose,
  onToggleMute,
  onUpdateGroup,
  onAddMember,
  onRemoveMember,
  onToggleAdmin,
  onLeaveGroup,
}) => {
  const isGroup = chat.type === 'group';
  const isAdmin = chat.adminUids.includes(myIdentity.uid);

  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(chat.name);
  const [description, setDescription] = useState(chat.description);
  const [showAddMember, setShowAddMember] = useState(false);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const peerUid = !isGroup
    ? chat.memberUids.find((id) => id !== myIdentity.uid) || myIdentity.uid
    : null;
  const peerUser = peerUid ? directoryByUid[peerUid] : undefined;

  useEffect(() => {
    setName(chat.name);
    setDescription(chat.description);
  }, [chat.name, chat.description]);

  const addableContacts = allContacts.filter((c) => !chat.memberUids.includes(c.uid));

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    try {
      await onUpdateGroup(name, description);
      setEditing(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update group.');
    }
  };

  const handleAdd = async (peer: UserPublic) => {
    setBusyUid(peer.uid);
    setActionError(null);
    try {
      await onAddMember(peer);
      setShowAddMember(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to add member.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleRemove = async (uid: string) => {
    setBusyUid(uid);
    setActionError(null);
    try {
      await onRemoveMember(uid);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to remove member.');
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <aside className="fixed inset-y-0 right-0 z-40 w-full sm:w-96 border-l border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-[#0F1418] flex flex-col shadow-2xl">
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-200/80 dark:border-zinc-800">
        <h2 className="text-base font-semibold font-display text-zinc-900 dark:text-zinc-100">
          {isGroup ? 'Group Info' : 'Contact & Encryption'}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close details"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {actionError && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            {actionError}
          </div>
        )}

        {/* Header */}
        <div className="flex flex-col items-center text-center pb-5 border-b border-zinc-200/80 dark:border-zinc-800">
          <Avatar
            name={isGroup ? chat.name : peerUser?.displayName || 'User'}
            photoURL={peerUser?.photoURL}
            isGroup={isGroup}
            size="xl"
          />

          {!editing ? (
            <>
              <h3 className="mt-3.5 text-lg font-bold font-display text-zinc-900 dark:text-zinc-100">
                {isGroup ? chat.name : peerUser?.displayName || 'Direct Chat'}
              </h3>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 max-w-xs">
                {isGroup
                  ? chat.description || `${chat.memberUids.length} members · End-to-end encrypted`
                  : peerUser?.about || 'End-to-end encrypted contact'}
              </p>
              {isGroup && isAdmin && (
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="mt-3 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline min-h-[40px] px-3"
                >
                  Edit group details
                </button>
              )}
            </>
          ) : (
            <form onSubmit={handleSaveMeta} className="w-full mt-4 space-y-3 text-left">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                required
                placeholder="Group name"
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#161D22] px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-700/30 dark:focus:ring-teal-500/30 min-h-[44px]"
              />
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={240}
                rows={2}
                placeholder="Group description"
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#161D22] px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-700/30 dark:focus:ring-teal-500/30"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-semibold min-h-[44px]"
                >
                  <Check className="w-3.5 h-3.5" />
                  Save
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Chat Controls (Unified Hairline List) */}
        <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 divide-y divide-zinc-100 dark:divide-zinc-800/80 overflow-hidden">
          <button
            type="button"
            onClick={onToggleMute}
            className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-zinc-50 dark:hover:bg-[#161D22] transition-colors min-h-[56px]"
          >
            <div className="flex items-center gap-3">
              {isMuted ? (
                <BellOff className="w-5 h-5 text-zinc-400" />
              ) : (
                <Bell className="w-5 h-5 text-teal-700 dark:text-teal-400" />
              )}
              <div className="text-left">
                <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  {isMuted ? 'Notifications Muted' : 'Notifications Active'}
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">
                  Tap to {isMuted ? 'unmute' : 'mute'} alerts for this chat
                </div>
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onToggleChatLock}
            className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-zinc-50 dark:hover:bg-[#161D22] transition-colors min-h-[56px]"
          >
            <div className="flex items-center gap-3">
              {isChatLocked ? (
                <Lock className="w-5 h-5 text-teal-700 dark:text-teal-400" />
              ) : (
                <Unlock className="w-5 h-5 text-zinc-400" />
              )}
              <div className="text-left">
                <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  {isChatLocked ? 'Chat Locked' : 'Lock This Chat'}
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">
                  {passcodeEnabled
                    ? isChatLocked
                      ? 'Hidden behind your protection passcode'
                      : 'Require passcode to open this conversation'
                    : 'Set a passcode in Settings to lock individual chats'}
                </div>
              </div>
            </div>
          </button>
        </div>

        {/* E2EE Assurance */}
        <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/80 dark:bg-[#161D22]/70 p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-teal-700 dark:text-teal-400">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>End-to-End Encryption</span>
          </div>
          <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
            {isGroup
              ? 'Group messages are end-to-end encrypted. Removing a member automatically updates group encryption.'
              : 'Messages, media, and voice notes are end-to-end encrypted on your devices.'}
          </p>
        </div>

        {/* Group Members */}
        {isGroup && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                Members ({chat.memberUids.length} / 25)
              </h4>
              {isAdmin && addableContacts.length > 0 && chat.memberUids.length < 25 && (
                <button
                  type="button"
                  onClick={() => setShowAddMember((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline min-h-[40px] px-2"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{showAddMember ? 'Close' : 'Add Member'}</span>
                </button>
              )}
            </div>

            {showAddMember && (
              <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#161D22] p-3 space-y-1.5 max-h-48 overflow-y-auto">
                <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400 px-1">
                  Select contact to add
                </div>
                {addableContacts.map((contact) => (
                  <button
                    key={contact.uid}
                    type="button"
                    disabled={busyUid === contact.uid}
                    onClick={() => handleAdd(contact)}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-white dark:hover:bg-[#0F1418] text-left transition-colors min-h-[44px]"
                  >
                    <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      {contact.displayName}
                    </span>
                    <span className="text-xs font-medium text-teal-700 dark:text-teal-400 shrink-0">
                      {busyUid === contact.uid ? 'Adding...' : 'Add'}
                    </span>
                  </button>
                ))}
              </div>
            )}

            <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 overflow-hidden bg-white dark:bg-[#0F1418]">
              {chat.memberUids.map((uid) => {
                const profile = directoryByUid[uid];
                const memberIsAdmin = chat.adminUids.includes(uid);
                const isSelf = uid === myIdentity.uid;

                return (
                  <div
                    key={uid}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                        {isSelf ? 'You' : profile?.displayName || uid.slice(0, 8)}
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">
                        {memberIsAdmin ? 'Group Admin' : 'Member'}
                      </div>
                    </div>

                    {isAdmin && !isSelf && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={busyUid === uid}
                          onClick={() => onToggleAdmin(uid, !memberIsAdmin)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 min-h-[38px]"
                        >
                          {memberIsAdmin ? 'Demote' : 'Make Admin'}
                        </button>
                        <button
                          type="button"
                          disabled={busyUid === uid}
                          onClick={() => handleRemove(uid)}
                          aria-label="Remove member"
                          title="Remove member"
                          className="p-2 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 min-h-[38px] min-w-[38px] flex items-center justify-center"
                        >
                          <UserMinus className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {chat.memberUids.length > 1 && (
              <button
                type="button"
                onClick={async () => {
                  setActionError(null);
                  try {
                    await onLeaveGroup();
                  } catch (err) {
                    setActionError(
                      err instanceof Error ? err.message : 'Unable to leave group.'
                    );
                  }
                }}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-4 py-2.5 text-sm font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/50 transition-colors min-h-[44px]"
              >
                <LogOut className="w-4 h-4" />
                <span>Leave Group</span>
              </button>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
