import React, { useState } from 'react';
import { Check, Lock, Search, Users, X } from 'lucide-react';
import type { UserPublic } from '../types';
import { Avatar } from './Avatar';

interface NewChatModalProps {
  contacts: UserPublic[];
  onClose: () => void;
  onStartDirectChat: (peer: UserPublic) => Promise<void>;
  onCreateGroup: (name: string, description: string, members: UserPublic[]) => Promise<void>;
}

export const NewChatModal: React.FC<NewChatModalProps> = ({
  contacts,
  onClose,
  onStartDirectChat,
  onCreateGroup,
}) => {
  const [mode, setMode] = useState<'direct' | 'group'>('direct');
  const [search, setSearch] = useState('');
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const filtered = contacts.filter(
    (c) =>
      c.displayName.toLowerCase().includes(search.toLowerCase()) ||
      c.about.toLowerCase().includes(search.toLowerCase())
  );

  const toggleMember = (uid: string) => {
    setSelectedUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid].slice(0, 24)
    );
  };

  const handleDirect = async (peer: UserPublic) => {
    setBusy(true);
    try {
      await onStartDirectChat(peer);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleGroupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupName.trim() || selectedUids.length === 0) return;
    setBusy(true);
    try {
      const members = contacts.filter((c) => selectedUids.includes(c.uid));
      await onCreateGroup(groupName, groupDesc, members);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4">
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0F1418] shadow-2xl flex flex-col max-h-[88vh]">
        <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-3 mb-1 sm:hidden shrink-0" />
        <div className="flex items-center justify-between px-5 py-3.5 sm:py-4 border-b border-zinc-200/80 dark:border-zinc-800">
          <h2 className="text-base font-bold font-display text-zinc-900 dark:text-zinc-100">
            New Encrypted Conversation
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 pt-4">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-[#161D22]">
            <button
              type="button"
              onClick={() => setMode('direct')}
              className={`py-2 rounded-lg text-xs font-semibold transition-colors min-h-[40px] ${
                mode === 'direct'
                  ? 'bg-white dark:bg-[#0F1418] text-zinc-900 dark:text-zinc-100 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              Direct Message
            </button>
            <button
              type="button"
              onClick={() => setMode('group')}
              className={`py-2 rounded-lg text-xs font-semibold transition-colors min-h-[40px] ${
                mode === 'group'
                  ? 'bg-white dark:bg-[#0F1418] text-zinc-900 dark:text-zinc-100 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              Encrypted Group
            </button>
          </div>
        </div>

        {mode === 'group' && (
          <form onSubmit={handleGroupSubmit} className="px-5 pt-4 space-y-3">
            <input
              type="text"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              maxLength={80}
              required
              placeholder="Group name (e.g. Design Team)"
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#161D22] px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-700/30 dark:focus:ring-teal-500/30 min-h-[44px]"
            />
            <input
              type="text"
              value={groupDesc}
              onChange={(e) => setGroupDesc(e.target.value)}
              maxLength={240}
              placeholder="Optional description"
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#161D22] px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-700/30 dark:focus:ring-teal-500/30 min-h-[44px]"
            />
            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                {selectedUids.length} selected (max 24)
              </span>
              <button
                type="submit"
                disabled={busy || !groupName.trim() || selectedUids.length === 0}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white transition-colors min-h-[44px]"
              >
                <Users className="w-4 h-4" />
                <span>{busy ? 'Creating...' : 'Create Group'}</span>
              </button>
            </div>
          </form>
        )}

        <div className="px-5 pt-4 pb-2">
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Orvia directory..."
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#161D22] pl-10 pr-4 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-700/30 dark:focus:ring-teal-500/30 min-h-[44px]"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 pb-5 divide-y divide-zinc-100 dark:divide-zinc-800/70">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
              No contacts found yet. Invite someone to sign in to Orvia to appear in your encrypted directory.
            </div>
          ) : (
            filtered.map((contact) => {
              const isSelected = selectedUids.includes(contact.uid);
              return (
                <button
                  key={contact.uid}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    mode === 'direct' ? handleDirect(contact) : toggleMember(contact.uid)
                  }
                  className="w-full flex items-center justify-between gap-3 px-2 py-2.5 hover:bg-zinc-50 dark:hover:bg-[#161D22] transition-colors text-left min-h-[58px]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar name={contact.displayName} photoURL={contact.photoURL} size="md" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {contact.displayName}
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate flex items-center gap-1">
                        <Lock className="w-3 h-3 shrink-0 text-teal-700 dark:text-teal-400" />
                        <span className="truncate">{contact.about}</span>
                      </div>
                    </div>
                  </div>

                  {mode === 'group' && (
                    <div
                      className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                        isSelected
                          ? 'bg-teal-700 border-teal-700 dark:bg-teal-600 dark:border-teal-600 text-white'
                          : 'border-zinc-300 dark:border-zinc-700'
                      }`}
                    >
                      {isSelected && <Check className="w-3.5 h-3.5" />}
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
