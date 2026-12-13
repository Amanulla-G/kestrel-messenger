import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  ArrowLeft,
  BatteryCharging,
  Camera,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Info,
  Lock,
  MessageSquare,
  Mic,
  Moon,
  Music,
  Package,
  Paperclip,
  Plus,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sun,
  Users,
  Video as VideoIcon,
  WifiOff,
  X,
} from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError, OperationType, testConnection } from './lib/firebase';
import {
  type AppSecurityConfig,
  createPasscodeVerifier,
  getDefaultSecurityConfig,
  loadSecurityConfig,
  saveSecurityConfig,
  verifyPasscode,
} from './lib/appLock';
import {
  addMemberToGroup,
  createEncryptedCloudBackup,
  createGroupChat,
  deleteEncryptedMessage,
  deleteSyncedContact,
  fetchAndDecryptAttachment,
  getMyChatsQuery,
  getOrCreateDirectChat,
  getPublicContactsQuery,
  getSyncedContactsQuery,
  leaveGroupChat,
  markMemberReceipts,
  provisionUserProfileAndKeys,
  removeGroupMemberAndRotateKey,
  resolveMemberRoomKey,
  restoreEncryptedCloudBackup,
  sendEncryptedMessage,
  syncPhoneContacts,
  toggleChatMute,
  toggleGroupAdminRole,
  updateDiscoverable,
  updateGroupMetadata,
  updatePresence,
  updatePublicProfileDetails,
  updateUserSettings,
} from './lib/chatService';
import { decryptJsonPayload, importPrivateKey } from './lib/crypto';
import {
  classifyAttachmentType,
  compressImageFile,
  formatBytes,
  formatChatListTime,
  MAX_ENCRYPTED_ATTACHMENT_BYTES,
  MAX_MULTI_CHUNK_FILE_BYTES,
} from './lib/media';
import { requestCameraAndMicPermissions, requestMicrophonePermission } from './lib/permissions';
import { playMessageChime, requestNotificationPermission, showIncomingMessageNotification } from './lib/notifications';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { AppLockOverlay } from './components/AppLockOverlay';
import { AuthGate } from './components/AuthGate';
import { Avatar } from './components/Avatar';
import { ContactSyncPanel } from './components/ContactSyncPanel';
import { MessageBubble } from './components/MessageBubble';
import { MobilePermissionsModal } from './components/MobilePermissionsModal';
import { VoiceRecorderBar } from './components/VoiceRecorderBar';
import { VideoRecorderModal } from './components/VideoRecorderModal';
import { GroupManagementDrawer } from './components/GroupManagementDrawer';
import { NewChatModal } from './components/NewChatModal';
import { OrviaMark } from './components/OrviaMark';
import { SettingsAndBackupView } from './components/SettingsAndBackupView';
import { PWAInstallButton } from './components/PWAInstallButton';
import type {
  Chat,
  ChatMember,
  ChatMessageDoc,
  DecryptedMessage,
  DecryptedMessagePayload,
  DeliveryStatus,
  IdentityKeyRecord,
  SyncedContact,
  UserPrivateBackup,
  UserPrivateInfo,
  UserPublic,
} from './types';

type NavTab = 'chats' | 'contacts' | 'settings';
type ChatFilter = 'all' | 'unread' | 'groups';

export default function App() {
  const isOnline = useOnlineStatus();

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [provisioning, setProvisioning] = useState(false);

  const [identity, setIdentity] = useState<IdentityKeyRecord | null>(null);
  const [publicProfile, setPublicProfile] = useState<UserPublic | null>(null);
  const [privateInfo, setPrivateInfo] = useState<UserPrivateInfo | null>(null);
  const [remoteBackup, setRemoteBackup] = useState<UserPrivateBackup | null>(null);

  const [systemDark, setSystemDark] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  );

  // Navigation & UI states
  const [activeTab, setActiveTab] = useState<NavTab>('chats');
  const [chatFilter, setChatFilter] = useState<ChatFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [showDetailsDrawer, setShowDetailsDrawer] = useState(false);
  const [showPermissionsModal, setShowPermissionsModal] = useState(false);
  const [showCameraModal, setShowCameraModal] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; title: string } | null>(null);
  const [toastError, setToastError] = useState<string | null>(null);

  // Chat protection, App Lock & Background Privacy Shield
  const [securityConfig, setSecurityConfig] = useState<AppSecurityConfig>(() =>
    getDefaultSecurityConfig('')
  );
  const [isAppLocked, setIsAppLocked] = useState(false);
  const [isBackgroundHidden, setIsBackgroundHidden] = useState(false);
  const [unlockedChatIds, setUnlockedChatIds] = useState<string[]>([]);
  const [pendingUnlockChatId, setPendingUnlockChatId] = useState<string | null>(null);

  // Real-time collections
  const [contacts, setContacts] = useState<UserPublic[]>([]);
  const [syncedContacts, setSyncedContacts] = useState<SyncedContact[]>([]);
  const [chats, setChats] = useState<Chat[]>([]);
  const [myMemberships, setMyMemberships] = useState<Record<string, ChatMember>>({});
  const [roomKeys, setRoomKeys] = useState<Record<string, CryptoKey>>({});
  const [chatPreviews, setChatPreviews] = useState<Record<string, string>>({});

  // Active chat state
  const [activeMembers, setActiveMembers] = useState<ChatMember[]>([]);
  const [activeMessages, setActiveMessages] = useState<DecryptedMessage[]>([]);
  const [pendingMessages, setPendingMessages] = useState<DecryptedMessage[]>([]);

  // Composer state
  const [draftText, setDraftText] = useState('');
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [replyTo, setReplyTo] = useState<DecryptedMessage | null>(null);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [sendingMessage, setSendingMessage] = useState(false);

  const attachmentUrlCacheRef = useRef<Map<string, string>>(new Map());
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const lastNotifiedMsgRef = useRef<Record<string, number>>({});
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const appInputRef = useRef<HTMLInputElement | null>(null);
  const anyFileInputRef = useRef<HTMLInputElement | null>(null);

  // System dark mode listener
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const isDark = useMemo(() => {
    const mode = privateInfo?.theme || 'system';
    if (mode === 'dark') return true;
    if (mode === 'light') return false;
    return systemDark;
  }, [privateInfo?.theme, systemDark]);

  // Apply .dark and .battery-saver classes on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  useEffect(() => {
    document.documentElement.classList.toggle('battery-saver', Boolean(privateInfo?.batterySaver));
  }, [privateInfo?.batterySaver]);

  const scrubDecryptedMemory = useCallback(() => {
    attachmentUrlCacheRef.current.forEach((url) => URL.revokeObjectURL(url));
    attachmentUrlCacheRef.current.clear();
    setActiveMessages([]);
    setPendingMessages([]);
    setDraftText('');
    setReplyTo(null);
    setLightboxImage(null);
    setShowDetailsDrawer(false);
  }, []);

  // Startup connection validation & Auth subscription
  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        scrubDecryptedMemory();
        setIdentity(null);
        setPublicProfile(null);
        setPrivateInfo(null);
        setChats([]);
        setSyncedContacts([]);
        setRoomKeys({});
        setChatPreviews({});
        setActiveChatId(null);
        setIsAppLocked(false);
        setUnlockedChatIds([]);
        setPendingUnlockChatId(null);
        return;
      }

      setProvisioning(true);
      try {
        const [res, secCfg] = await Promise.all([
          provisionUserProfileAndKeys(nextUser),
          loadSecurityConfig(nextUser.uid),
        ]);
        setIdentity(res.identity);
        setPublicProfile(res.publicProfile);
        setPrivateInfo(res.privateInfo);
        setSecurityConfig(secCfg);
        setIsAppLocked(secCfg.passcodeEnabled);
        setUnlockedChatIds([]);
        if (!secCfg.permissionsPrompted) {
          setShowPermissionsModal(true);
        }
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Failed to initialize account.');
      } finally {
        setProvisioning(false);
      }
    });
    return unsub;
  }, [scrubDecryptedMemory]);

  // Presence & Background Privacy Shield lifecycle
  useEffect(() => {
    if (!user) return;
    const handleVisibility = () => {
      updatePresence(user.uid, !document.hidden);
      if (document.hidden) {
        if (securityConfig.blurOnSwitch) {
          setIsBackgroundHidden(true);
        }
        setUnlockedChatIds([]);
      } else {
        setIsBackgroundHidden(false);
      }
    };
    const handleBeforeUnload = () => {
      updatePresence(user.uid, false);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [user, securityConfig.blurOnSwitch]);

  // Auto-Lock inactivity timer
  useEffect(() => {
    if (!user || !securityConfig.passcodeEnabled || securityConfig.autoLockMinutes <= 0 || isAppLocked) {
      return;
    }
    const timeoutMs = securityConfig.autoLockMinutes * 60 * 1000;
    let timer = window.setTimeout(() => {
      scrubDecryptedMemory();
      setUnlockedChatIds([]);
      setIsAppLocked(true);
    }, timeoutMs);

    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        scrubDecryptedMemory();
        setUnlockedChatIds([]);
        setIsAppLocked(true);
      }, timeoutMs);
    };

    const events = ['pointerdown', 'keydown', 'mousemove', 'touchstart'] as const;
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [user, securityConfig.passcodeEnabled, securityConfig.autoLockMinutes, isAppLocked, scrubDecryptedMemory]);

  // Subscribe to owner's private settings & backup
  useEffect(() => {
    if (!authReady || !user) return;
    const infoUnsub = onSnapshot(
      doc(db, 'users', user.uid, 'private', 'info'),
      (snap) => {
        if (snap.exists()) setPrivateInfo(snap.data() as UserPrivateInfo);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${user.uid}/private/info`)
    );
    const backupUnsub = onSnapshot(
      doc(db, 'users', user.uid, 'private', 'backup'),
      (snap) => {
        setRemoteBackup(snap.exists() ? (snap.data() as UserPrivateBackup) : null);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${user.uid}/private/backup`)
    );
    return () => {
      infoUnsub();
      backupUnsub();
    };
  }, [authReady, user]);

  // Subscribe to public directory & owner's synced contacts
  useEffect(() => {
    if (!authReady || !user) return;
    const unsubDir = onSnapshot(
      getPublicContactsQuery(50),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as UserPublic);
        setContacts(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'users_public')
    );
    const unsubSynced = onSnapshot(
      getSyncedContactsQuery(user.uid, 100),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as SyncedContact)
          .sort((a, b) => a.name.localeCompare(b.name));
        setSyncedContacts(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${user.uid}/contacts`)
    );
    return () => {
      unsubDir();
      unsubSynced();
    };
  }, [authReady, user]);

  const directoryByUid = useMemo(() => {
    const map: Record<string, UserPublic> = {};
    contacts.forEach((c) => {
      map[c.uid] = c;
    });
    if (publicProfile) map[publicProfile.uid] = publicProfile;
    return map;
  }, [contacts, publicProfile]);

  const otherContacts = useMemo(
    () => contacts.filter((c) => c.uid !== user?.uid),
    [contacts, user?.uid]
  );

  // Subscribe to user's chats
  useEffect(() => {
    if (!authReady || !user) return;
    const unsub = onSnapshot(
      getMyChatsQuery(user.uid, 40),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as Chat)
          .sort((a, b) => {
            const ta = a.lastMessageAt?.toMillis() || a.createdAt?.toMillis() || 0;
            const tb = b.lastMessageAt?.toMillis() || b.createdAt?.toMillis() || 0;
            return tb - ta;
          });
        setChats(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'chats')
    );
    return unsub;
  }, [authReady, user]);

  // Resolve my membership + room keys + decrypt lastMessage previews
  useEffect(() => {
    if (!user || !identity || chats.length === 0) return;
    let cancelled = false;

    async function syncKeysAndPreviews() {
      if (!user || !identity) return;
      const myPrivKey = await importPrivateKey(identity.privateKeyJwk);
      const nextMemberships: Record<string, ChatMember> = {};
      const nextKeys: Record<string, CryptoKey> = {};
      const nextPreviews: Record<string, string> = {};

      for (const chat of chats) {
        try {
          const memberSnap = await getDoc(doc(db, 'chats', chat.id, 'members', user.uid));
          if (!memberSnap.exists()) continue;
          const memberData = memberSnap.data() as ChatMember;
          nextMemberships[chat.id] = memberData;

          const roomKey = await resolveMemberRoomKey(
            user.uid,
            chat.id,
            memberData,
            myPrivKey,
            chat.keyVersion
          );
          if (roomKey) {
            nextKeys[`${chat.id}_v${chat.keyVersion}`] = roomKey;
            if (chat.lastMessageCiphertext && chat.lastMessageIv) {
              const previewKey = await resolveMemberRoomKey(
                user.uid,
                chat.id,
                memberData,
                myPrivKey,
                chat.lastMessageKeyVersion || chat.keyVersion
              );
              if (previewKey) {
                try {
                  const decoded = await decryptJsonPayload<{ preview: string }>(
                    previewKey,
                    chat.lastMessageCiphertext,
                    chat.lastMessageIv
                  );
                  nextPreviews[chat.id] = decoded.preview;
                } catch {
                  nextPreviews[chat.id] = 'Encrypted message';
                }
              }
            }
          }

          // Mark delivered if a newer message exists from someone else
          const lastMsgMs = chat.lastMessageAt?.toMillis() || 0;
          const myDeliveredMs = memberData.lastDeliveredAt?.toMillis() || 0;
          if (
            chat.lastMessageType !== 'none' &&
            chat.lastMessageSenderId !== user.uid &&
            lastMsgMs > myDeliveredMs
          ) {
            markMemberReceipts(chat.id, user.uid, activeChatId === chat.id && Boolean(privateInfo?.readReceipts));

            // Trigger notification if newly arrived & unmuted
            const prevNotified = lastNotifiedMsgRef.current[chat.id] || 0;
            if (lastMsgMs > prevNotified && !memberData.muted) {
              lastNotifiedMsgRef.current[chat.id] = lastMsgMs;
              const suppressPreview =
                securityConfig.hideNotificationPreviews ||
                isAppLocked ||
                securityConfig.lockedChatIds.includes(chat.id);
              const senderName =
                directoryByUid[chat.lastMessageSenderId]?.displayName || 'New message';
              const title = suppressPreview
                ? 'Orvia Messenger'
                : chat.type === 'group'
                ? `${chat.name} · ${senderName}`
                : senderName;
              const previewBody = suppressPreview
                ? 'New encrypted message'
                : nextPreviews[chat.id] || 'New end-to-end encrypted message';

              if (privateInfo?.notificationsEnabled) {
                if (document.hidden || isAppLocked) {
                  showIncomingMessageNotification(title, previewBody, chat.id);
                } else if (activeChatId !== chat.id) {
                  playMessageChime();
                }
              }
            }
          }
        } catch {
          // Skip transient member read issues
        }
      }

      if (!cancelled) {
        setMyMemberships((prev) => ({ ...prev, ...nextMemberships }));
        setRoomKeys((prev) => ({ ...prev, ...nextKeys }));
        setChatPreviews((prev) => ({ ...prev, ...nextPreviews }));
      }
    }

    syncKeysAndPreviews();
    return () => {
      cancelled = true;
    };
  }, [
    chats,
    user,
    identity,
    activeChatId,
    privateInfo?.readReceipts,
    privateInfo?.notificationsEnabled,
    directoryByUid,
    securityConfig.hideNotificationPreviews,
    securityConfig.lockedChatIds,
    isAppLocked,
  ]);

  // Subscribe ONLY to active chat's members and messages (Battery & Quota Efficient!)
  useEffect(() => {
    const activeLockedAndHidden =
      activeChatId &&
      securityConfig.passcodeEnabled &&
      securityConfig.lockedChatIds.includes(activeChatId) &&
      !unlockedChatIds.includes(activeChatId);

    if (!authReady || !user || !activeChatId || !identity || isAppLocked || activeLockedAndHidden) {
      setActiveMembers([]);
      setActiveMessages([]);
      return;
    }

    const membersUnsub = onSnapshot(
      collection(db, 'chats', activeChatId, 'members'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ChatMember);
        setActiveMembers(list);
        const mine = list.find((m) => m.uid === user.uid);
        if (mine) {
          setMyMemberships((prev) => ({ ...prev, [activeChatId]: mine }));
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `chats/${activeChatId}/members`)
    );

    const msgsQuery = query(
      collection(db, 'chats', activeChatId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(100)
    );

    const msgsUnsub = onSnapshot(
      msgsQuery,
      async (snap) => {
        const myPrivKey = await importPrivateKey(identity.privateKeyJwk);
        const docs = snap.docs.map((d) => d.data() as ChatMessageDoc);

        const decryptedList: DecryptedMessage[] = [];
        for (const msg of docs) {
          const cacheKey = `${activeChatId}_v${msg.keyVersion}`;
          let key: CryptoKey | null | undefined = roomKeys[cacheKey];
          if (!key) {
            const memberDoc = myMemberships[activeChatId];
            if (memberDoc) {
              key = await resolveMemberRoomKey(
                user.uid,
                activeChatId,
                memberDoc,
                myPrivKey,
                msg.keyVersion
              );
            }
          }

          let payload: DecryptedMessagePayload = { text: '' };
          let decryptionError = false;
          if (key) {
            try {
              payload = await decryptJsonPayload<DecryptedMessagePayload>(
                key,
                msg.ciphertext,
                msg.iv
              );
            } catch {
              decryptionError = true;
            }
          } else {
            decryptionError = true;
          }

          decryptedList.push({
            id: msg.id,
            chatId: activeChatId,
            senderId: msg.senderId,
            type: msg.type,
            keyVersion: msg.keyVersion,
            attachmentId: msg.attachmentId,
            replyToId: msg.replyToId,
            createdAtMs: msg.createdAt?.toMillis() || Date.now(),
            decryptionError,
            payload,
          });
        }

        setActiveMessages(decryptedList);
        // Mark read when viewing chat
        markMemberReceipts(activeChatId, user.uid, Boolean(privateInfo?.readReceipts));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `chats/${activeChatId}/messages`)
    );

    return () => {
      membersUnsub();
      msgsUnsub();
    };
  }, [
    authReady,
    user,
    activeChatId,
    identity,
    roomKeys,
    myMemberships,
    privateInfo?.readReceipts,
    isAppLocked,
    securityConfig.passcodeEnabled,
    securityConfig.lockedChatIds,
    unlockedChatIds,
  ]);

  // Auto-scroll on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: privateInfo?.batterySaver ? 'auto' : 'smooth',
    });
  }, [activeMessages.length, pendingMessages.length, privateInfo?.batterySaver]);

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) || null,
    [chats, activeChatId]
  );

  const getChatDisplayTitle = useCallback(
    (chat: Chat): string => {
      if (chat.type === 'group') return chat.name || 'Encrypted Group';
      const peerUid = chat.memberUids.find((id) => id !== user?.uid) || user?.uid || '';
      return directoryByUid[peerUid]?.displayName || 'Direct Chat';
    },
    [directoryByUid, user?.uid]
  );

  const getChatPeer = useCallback(
    (chat: Chat): UserPublic | undefined => {
      if (chat.type !== 'direct') return undefined;
      const peerUid = chat.memberUids.find((id) => id !== user?.uid);
      return peerUid ? directoryByUid[peerUid] : undefined;
    },
    [directoryByUid, user?.uid]
  );

  const isChatUnread = useCallback(
    (chat: Chat): boolean => {
      if (!user || chat.lastMessageType === 'none' || chat.lastMessageSenderId === user.uid) {
        return false;
      }
      const myMember = myMemberships[chat.id];
      const lastMsgMs = chat.lastMessageAt?.toMillis() || 0;
      const lastReadMs = myMember?.lastReadAt?.toMillis() || 0;
      return lastMsgMs > lastReadMs;
    },
    [myMemberships, user]
  );

  const filteredChats = useMemo(() => {
    return chats.filter((chat) => {
      if (chatFilter === 'unread' && !isChatUnread(chat)) return false;
      if (chatFilter === 'groups' && chat.type !== 'group') return false;
      if (!searchQuery.trim()) return true;
      const title = getChatDisplayTitle(chat).toLowerCase();
      const preview = (chatPreviews[chat.id] || '').toLowerCase();
      return (
        title.includes(searchQuery.toLowerCase()) ||
        preview.includes(searchQuery.toLowerCase())
      );
    });
  }, [chats, chatFilter, isChatUnread, searchQuery, getChatDisplayTitle, chatPreviews]);

  const getMessageDeliveryStatus = useCallback(
    (msg: DecryptedMessage): DeliveryStatus => {
      if (msg.pending) return 'sending';
      if (!user) return 'sent';
      const others = activeMembers.filter((m) => m.uid !== user.uid);
      if (others.length === 0) return 'read';

      const allowReadReceipts = privateInfo?.readReceipts !== false;
      const allRead =
        allowReadReceipts &&
        others.some((m) => (m.lastReadAt?.toMillis() || 0) >= msg.createdAtMs);
      if (allRead) return 'read';

      const anyDelivered = others.some(
        (m) => (m.lastDeliveredAt?.toMillis() || 0) >= msg.createdAtMs
      );
      if (anyDelivered) return 'delivered';

      return 'sent';
    },
    [activeMembers, privateInfo?.readReceipts, user]
  );

  const getActiveRoomKey = useCallback(async (): Promise<CryptoKey | null> => {
    if (!activeChat || !user || !identity) return null;
    const cacheKey = `${activeChat.id}_v${activeChat.keyVersion}`;
    if (roomKeys[cacheKey]) return roomKeys[cacheKey];
    const member =
      activeMembers.find((m) => m.uid === user.uid) || myMemberships[activeChat.id];
    if (!member) return null;
    const myPriv = await importPrivateKey(identity.privateKeyJwk);
    const key = await resolveMemberRoomKey(
      user.uid,
      activeChat.id,
      member,
      myPriv,
      activeChat.keyVersion
    );
    if (key) {
      setRoomKeys((prev) => ({ ...prev, [cacheKey]: key }));
    }
    return key;
  }, [activeChat, activeMembers, identity, myMemberships, roomKeys, user]);

  const handleResolveAttachment = useCallback(
    async (attachmentId: string, mimeType: string, chunkIds?: string[]): Promise<string> => {
      const cached = attachmentUrlCacheRef.current.get(attachmentId);
      if (cached) return cached;
      if (!activeChatId) throw new Error('No active chat');
      const roomKey = await getActiveRoomKey();
      if (!roomKey) throw new Error('Missing chat decryption key');
      const bytes = await fetchAndDecryptAttachment(activeChatId, attachmentId, roomKey, chunkIds);
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeType });
      const url = URL.createObjectURL(blob);
      attachmentUrlCacheRef.current.set(attachmentId, url);
      return url;
    },
    [activeChatId, getActiveRoomKey]
  );

  const handleSendText = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = draftText.trim();
    if (!trimmed || !activeChat || !user || !privateInfo || sendingMessage) return;

    const roomKey = await getActiveRoomKey();
    if (!roomKey) {
      setToastError('Unable to locate chat encryption key.');
      return;
    }

    const tempId = `pending_${Date.now()}`;
    const payload: DecryptedMessagePayload = {
      text: trimmed,
      ...(replyTo
        ? {
            replyPreview:
              replyTo.payload.text ||
              replyTo.payload.fileName ||
              (replyTo.type === 'voice' ? 'Voice message' : 'Attachment'),
            replySenderName:
              replyTo.senderId === user.uid
                ? 'You'
                : directoryByUid[replyTo.senderId]?.displayName || 'Member',
          }
        : {}),
    };

    const optimistic: DecryptedMessage = {
      id: tempId,
      chatId: activeChat.id,
      senderId: user.uid,
      type: 'text',
      keyVersion: activeChat.keyVersion,
      attachmentId: '',
      replyToId: replyTo?.id || '',
      createdAtMs: Date.now(),
      pending: true,
      payload,
    };

    setDraftText('');
    const replyRefId = replyTo?.id || '';
    setReplyTo(null);
    setPendingMessages((prev) => [...prev, optimistic]);
    setSendingMessage(true);

    try {
      await sendEncryptedMessage({
        chatId: activeChat.id,
        senderId: user.uid,
        roomKey,
        keyVersion: activeChat.keyVersion,
        type: 'text',
        payload,
        replyToId: replyRefId,
        currentStats: {
          bytesSent: privateInfo.bytesSent,
          bytesSaved: privateInfo.bytesSaved,
        },
      });
    } catch (err) {
      setToastError(err instanceof Error ? err.message : 'Failed to send encrypted message.');
    } finally {
      setPendingMessages((prev) => prev.filter((m) => m.id !== tempId));
      setSendingMessage(false);
    }
  };

  const handleSendVoice = async (
    bytes: Uint8Array,
    mimeType: string,
    durationMs: number,
    waveform: number[]
  ) => {
    if (!activeChat || !user || !privateInfo) return;
    const roomKey = await getActiveRoomKey();
    if (!roomKey) return;

    const payload: DecryptedMessagePayload = {
      text: '',
      mimeType,
      durationMs,
      waveform,
      fileSize: bytes.byteLength,
    };

    await sendEncryptedMessage({
      chatId: activeChat.id,
      senderId: user.uid,
      roomKey,
      keyVersion: activeChat.keyVersion,
      type: 'voice',
      payload,
      attachmentBytes: bytes,
      currentStats: {
        bytesSent: privateInfo.bytesSent,
        bytesSaved: privateInfo.bytesSaved,
      },
    });
  };

  const sendEncryptedAttachmentFile = async (
    file: File,
    forcedType?: 'image' | 'video' | 'voice' | 'app' | 'file'
  ) => {
    if (!activeChat || !user || !privateInfo) return;
    const roomKey = await getActiveRoomKey();
    if (!roomKey) return;

    const detectedType = forcedType || classifyAttachmentType(file);
    setSendingMessage(true);

    try {
      if (detectedType === 'image') {
        const compressed = await compressImageFile(file, privateInfo.lowDataMode);
        if (compressed.bytes.byteLength > MAX_ENCRYPTED_ATTACHMENT_BYTES) {
          setToastError('Compressed photo exceeds 600 KB encrypted transfer limit.');
          return;
        }
        await sendEncryptedMessage({
          chatId: activeChat.id,
          senderId: user.uid,
          roomKey,
          keyVersion: activeChat.keyVersion,
          type: 'image',
          payload: {
            text: '',
            fileName: compressed.fileName,
            fileSize: compressed.compressedBytes,
            mimeType: compressed.mimeType,
            originalBytes: compressed.originalBytes,
            compressedBytes: compressed.compressedBytes,
          },
          attachmentBytes: compressed.bytes,
          currentStats: {
            bytesSent: privateInfo.bytesSent,
            bytesSaved: privateInfo.bytesSaved,
          },
        });
        return;
      }

      if (file.size > MAX_MULTI_CHUNK_FILE_BYTES) {
        setToastError(
          `${file.name} is ${formatBytes(file.size)}. Maximum encrypted transfer size is ${formatBytes(
            MAX_MULTI_CHUNK_FILE_BYTES
          )}.`
        );
        return;
      }

      const bytes = new Uint8Array(await file.arrayBuffer());
      await sendEncryptedMessage({
        chatId: activeChat.id,
        senderId: user.uid,
        roomKey,
        keyVersion: activeChat.keyVersion,
        type: detectedType,
        payload: {
          text: '',
          fileName: file.name,
          fileSize: file.size,
          mimeType: file.type || 'application/octet-stream',
        },
        attachmentBytes: bytes,
        currentStats: {
          bytesSent: privateInfo.bytesSent,
          bytesSaved: privateInfo.bytesSaved,
        },
      });
    } catch (err) {
      setToastError(err instanceof Error ? err.message : 'Failed to encrypt attachment.');
    } finally {
      setSendingMessage(false);
    }
  };

  const handleSelectAttachment =
    (forcedType?: 'image' | 'video' | 'voice' | 'app' | 'file') =>
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      setShowAttachMenu(false);
      for (const file of files) {
        await sendEncryptedAttachmentFile(file, forcedType);
      }
    };

  const handleSendCapturedVideo = async (
    bytes: Uint8Array,
    mimeType: string,
    fileName: string,
    durationMs: number
  ) => {
    if (!activeChat || !user || !privateInfo) return;
    const roomKey = await getActiveRoomKey();
    if (!roomKey) return;

    await sendEncryptedMessage({
      chatId: activeChat.id,
      senderId: user.uid,
      roomKey,
      keyVersion: activeChat.keyVersion,
      type: 'video',
      payload: {
        text: '',
        fileName,
        fileSize: bytes.byteLength,
        mimeType,
        durationMs,
      },
      attachmentBytes: bytes,
      currentStats: {
        bytesSent: privateInfo.bytesSent,
        bytesSaved: privateInfo.bytesSaved,
      },
    });
  };

  const handleOpenCamera = async () => {
    setShowAttachMenu(false);
    const perms = await requestCameraAndMicPermissions();
    if (perms.camera === 'denied') {
      setShowPermissionsModal(true);
      return;
    }
    setShowCameraModal(true);
  };

  const handleStartVoiceNote = async () => {
    const status = await requestMicrophonePermission();
    if (status === 'denied') {
      setShowPermissionsModal(true);
      return;
    }
    setRecordingVoice(true);
  };

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    }
  };

  const handleLockWorkspace = useCallback(() => {
    scrubDecryptedMemory();
    setUnlockedChatIds([]);
    setActiveChatId(null);
    setIsAppLocked(true);
  }, [scrubDecryptedMemory]);

  const handleVerifyPasscodeAttempt = useCallback(
    async (passcode: string): Promise<boolean> => {
      if (securityConfig.lockoutUntil > Date.now()) return false;
      const ok = await verifyPasscode(
        passcode,
        securityConfig.salt,
        securityConfig.verifierHash
      );
      if (ok) {
        const updated: AppSecurityConfig = {
          ...securityConfig,
          failedAttempts: 0,
          lockoutUntil: 0,
        };
        setSecurityConfig(updated);
        await saveSecurityConfig(updated);
        if (pendingUnlockChatId) {
          setUnlockedChatIds((prev) => Array.from(new Set([...prev, pendingUnlockChatId])));
          setActiveChatId(pendingUnlockChatId);
          setPendingUnlockChatId(null);
          setShowDetailsDrawer(false);
        } else {
          setIsAppLocked(false);
        }
        return true;
      }

      const nextFailed = securityConfig.failedAttempts + 1;
      const lockoutMs = nextFailed >= 5 ? Math.min(300000, 30000 * Math.pow(2, nextFailed - 5)) : 0;
      const updated: AppSecurityConfig = {
        ...securityConfig,
        failedAttempts: nextFailed,
        lockoutUntil: lockoutMs > 0 ? Date.now() + lockoutMs : 0,
      };
      setSecurityConfig(updated);
      await saveSecurityConfig(updated);
      return false;
    },
    [securityConfig, pendingUnlockChatId]
  );

  const handleSetPasscode = async (currentPass: string, nextPass: string) => {
    if (!user) return;
    if (securityConfig.passcodeEnabled) {
      const ok = await verifyPasscode(
        currentPass,
        securityConfig.salt,
        securityConfig.verifierHash
      );
      if (!ok) throw new Error('Current passcode is incorrect.');
    }
    const { salt, verifierHash } = await createPasscodeVerifier(nextPass);
    const updated: AppSecurityConfig = {
      ...securityConfig,
      passcodeEnabled: true,
      salt,
      verifierHash,
      failedAttempts: 0,
      lockoutUntil: 0,
    };
    setSecurityConfig(updated);
    await saveSecurityConfig(updated);
  };

  const handleDisablePasscode = async (currentPass: string) => {
    if (!user) return;
    const ok = await verifyPasscode(
      currentPass,
      securityConfig.salt,
      securityConfig.verifierHash
    );
    if (!ok) throw new Error('Current passcode is incorrect.');
    const updated: AppSecurityConfig = {
      ...securityConfig,
      passcodeEnabled: false,
      salt: '',
      verifierHash: '',
      lockedChatIds: [],
      failedAttempts: 0,
      lockoutUntil: 0,
    };
    setSecurityConfig(updated);
    setIsAppLocked(false);
    setUnlockedChatIds([]);
    await saveSecurityConfig(updated);
  };

  const handleUpdateSecurityConfig = async (
    updates: Partial<
      Pick<AppSecurityConfig, 'autoLockMinutes' | 'blurOnSwitch' | 'hideNotificationPreviews'>
    >
  ) => {
    const updated: AppSecurityConfig = { ...securityConfig, ...updates };
    setSecurityConfig(updated);
    await saveSecurityConfig(updated);
  };

  const handleToggleChatLock = async (chatId: string) => {
    if (!securityConfig.passcodeEnabled) {
      setToastError('Set an App Lock passcode in Settings first to lock individual chats.');
      setActiveTab('settings');
      setShowDetailsDrawer(false);
      return;
    }
    const currentlyLocked = securityConfig.lockedChatIds.includes(chatId);
    const nextLocked = currentlyLocked
      ? securityConfig.lockedChatIds.filter((id) => id !== chatId)
      : [...securityConfig.lockedChatIds, chatId];
    const updated: AppSecurityConfig = {
      ...securityConfig,
      lockedChatIds: nextLocked,
    };
    setSecurityConfig(updated);
    await saveSecurityConfig(updated);
    if (!currentlyLocked) {
      setUnlockedChatIds((prev) => prev.filter((id) => id !== chatId));
      setShowDetailsDrawer(false);
      setActiveChatId(null);
    }
  };

  const handleSelectChat = (chatId: string) => {
    const isLockedChat =
      securityConfig.passcodeEnabled && securityConfig.lockedChatIds.includes(chatId);
    if (isLockedChat && !unlockedChatIds.includes(chatId)) {
      setPendingUnlockChatId(chatId);
      return;
    }
    setActiveChatId(chatId);
    setShowDetailsDrawer(false);
  };

  const handleStartDirectChat = async (peer: UserPublic) => {
    if (!identity) return;
    const chatId = await getOrCreateDirectChat(identity, peer);
    handleSelectChat(chatId);
    setActiveTab('chats');
  };

  const handleCreateGroup = async (
    name: string,
    description: string,
    members: UserPublic[]
  ) => {
    if (!identity) return;
    const chatId = await createGroupChat(identity, name, description, members);
    setActiveChatId(chatId);
    setActiveTab('chats');
    setShowDetailsDrawer(false);
  };

  if (!authReady || provisioning) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F5F7F6] dark:bg-[#080B0D] text-zinc-600 dark:text-zinc-300">
        <div className="flex flex-col items-center gap-3.5">
          <OrviaMark className="w-11 h-11" />
          <p className="text-sm font-medium">Unlocking encrypted workspace...</p>
        </div>
      </div>
    );
  }

  if (!user || !identity || !publicProfile || !privateInfo) {
    return (
      <AuthGate
        onSignIn={handleSignIn}
        isDark={isDark}
        onToggleTheme={() => setSystemDark((d) => !d)}
        authError={authError}
      />
    );
  }

  const combinedMessages = [...activeMessages, ...pendingMessages];
  const myActiveMember = activeChat ? myMemberships[activeChat.id] : undefined;

  return (
    <div className="h-[100dvh] w-full flex flex-col md:flex-row bg-[#F5F7F6] dark:bg-[#080B0D] text-zinc-900 dark:text-zinc-100 overflow-hidden">
      {/* Desktop Navigation Rail */}
      <nav
        aria-label="Primary navigation"
        className="hidden md:flex flex-col items-center justify-between w-[74px] shrink-0 border-r border-zinc-200/80 dark:border-zinc-800/80 bg-white dark:bg-[#0F1418] py-5"
      >
        <div className="flex flex-col items-center gap-2.5">
          <div className="mb-4">
            <OrviaMark className="w-10 h-10" />
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('chats')}
            aria-label="Chats"
            title="Chats"
            className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-colors ${
              activeTab === 'chats'
                ? 'bg-teal-700 text-white dark:bg-teal-600 shadow-xs'
                : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800/80'
            }`}
          >
            <MessageSquare className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('contacts')}
            aria-label="Contacts"
            title="Contacts Directory"
            className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-colors ${
              activeTab === 'contacts'
                ? 'bg-teal-700 text-white dark:bg-teal-600 shadow-xs'
                : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800/80'
            }`}
          >
            <Users className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            aria-label="Settings and Backup"
            title="Settings, Backup & Battery"
            className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-colors ${
              activeTab === 'settings'
                ? 'bg-teal-700 text-white dark:bg-teal-600 shadow-xs'
                : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800/80'
            }`}
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-3">
          {securityConfig.passcodeEnabled && (
            <button
              type="button"
              onClick={handleLockWorkspace}
              aria-label="Lock app now"
              title="Lock App"
              className="w-11 h-11 rounded-xl text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 flex items-center justify-center"
            >
              <Lock className="w-5 h-5" />
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              updateUserSettings(user.uid, {
                theme: isDark ? 'light' : 'dark',
              })
            }
            aria-label="Toggle dark mode"
            title="Toggle Dark / Light Mode"
            className="w-11 h-11 rounded-xl text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 flex items-center justify-center"
          >
            {isDark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            title={publicProfile.displayName}
            className="rounded-2xl focus-visible:outline-2 focus-visible:outline-teal-500"
          >
            <Avatar name={publicProfile.displayName} photoURL={publicProfile.photoURL} size="md" />
          </button>
        </div>
      </nav>

      {/* Main Content Area */}
      {activeTab === 'settings' ? (
        <SettingsAndBackupView
          publicProfile={publicProfile}
          privateInfo={privateInfo}
          identity={identity}
          remoteBackup={remoteBackup}
          totalMessagesCount={activeMessages.length}
          securityConfig={securityConfig}
          onUpdateProfile={async (name, about, photoURL, phoneNumber) => {
            const res = await updatePublicProfileDetails(
              user.uid,
              name,
              about,
              photoURL,
              phoneNumber
            );
            setPublicProfile((p) =>
              p ? { ...p, displayName: name, about, photoURL, phoneHash: res.phoneHash } : p
            );
            setPrivateInfo((pi) => (pi ? { ...pi, phoneNumber: res.phoneNumber } : pi));
          }}
          onUpdateSettings={async (updates) => {
            await updateUserSettings(user.uid, updates);
          }}
          onUpdateDiscoverable={async (discoverable) => {
            await updateDiscoverable(user.uid, discoverable);
            setPublicProfile((p) => (p ? { ...p, discoverable } : p));
          }}
          onSetPasscode={handleSetPasscode}
          onDisablePasscode={handleDisablePasscode}
          onUpdateSecurityConfig={handleUpdateSecurityConfig}
          onLockNow={handleLockWorkspace}
          onRequestNotifications={async () => {
            const perm = await requestNotificationPermission();
            if (perm === 'granted') {
              await updateUserSettings(user.uid, { notificationsEnabled: true });
              playMessageChime();
            } else {
              setToastError('Notification permission was blocked by the browser.');
            }
          }}
          onOpenPermissionsModal={() => setShowPermissionsModal(true)}
          onCreateBackup={async (passphrase) => {
            const b = await createEncryptedCloudBackup(
              user.uid,
              passphrase,
              identity,
              activeMessages.length
            );
            setRemoteBackup(b);
          }}
          onRestoreBackup={async (passphrase) => {
            if (!remoteBackup) throw new Error('No cloud backup found.');
            const res = await restoreEncryptedCloudBackup(user.uid, passphrase, remoteBackup);
            setIdentity(res.identity);
            return res.restoredRoomKeys;
          }}
          onSignOut={() => signOut(auth)}
        />
      ) : (
        <div className="flex-1 flex min-w-0 min-h-0">
          {/* Left List Pane (Chats or Contacts Directory) */}
          <section
            className={`${
              activeChatId ? 'hidden md:flex' : 'flex'
            } flex-col w-full md:w-[330px] lg:w-[360px] shrink-0 border-r border-zinc-200/80 dark:border-zinc-800/80 bg-white dark:bg-[#0F1418] min-h-0`}
          >
            {/* Compact Sticky Header */}
            <header className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-zinc-200/70 dark:border-zinc-800/80 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="md:hidden">
                  <OrviaMark className="w-7 h-7" />
                </div>
                <h1 className="text-lg font-bold tracking-tight font-display truncate">
                  {activeTab === 'chats' ? 'Messages' : 'Contacts'}
                </h1>
                {privateInfo.batterySaver && (
                  <BatteryCharging
                    className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0"
                    aria-label="Battery Saver Active"
                  />
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {securityConfig.passcodeEnabled && (
                  <button
                    type="button"
                    onClick={handleLockWorkspace}
                    aria-label="Lock app"
                    className="md:hidden min-h-[44px] min-w-[44px] rounded-xl border border-zinc-200 dark:border-zinc-800 text-teal-700 dark:text-teal-400 flex items-center justify-center"
                  >
                    <Lock className="w-4 h-4" />
                  </button>
                )}
                <div className="md:hidden">
                  <PWAInstallButton compact />
                </div>
                <button
                  type="button"
                  onClick={() => setShowNewChatModal(true)}
                  aria-label="Start new chat or group"
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white flex items-center justify-center transition-colors"
                >
                  <Plus className="w-5 h-5" />
                </button>
              </div>
            </header>

            {/* Search & Filters */}
            <div className="p-3 space-y-2.5 border-b border-zinc-100 dark:border-zinc-800/70 shrink-0">
              <div className="relative">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    activeTab === 'chats'
                      ? 'Search encrypted chats...'
                      : 'Search contacts...'
                  }
                  className="w-full rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-zinc-50 dark:bg-[#161D22] pl-10 pr-4 py-2 text-sm min-h-[42px] focus:outline-none focus:border-teal-600"
                />
              </div>

              {activeTab === 'chats' && (
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-[#161D22]">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'unread', label: 'Unread' },
                      { id: 'groups', label: 'Groups' },
                    ] as { id: ChatFilter; label: string }[]
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setChatFilter(tab.id)}
                      className={`py-1.5 rounded-lg text-xs font-semibold transition-colors min-h-[34px] ${
                        chatFilter === tab.id
                          ? 'bg-white dark:bg-[#0F1418] text-zinc-900 dark:text-zinc-100 shadow-xs'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Scrollable List */}
            <div className="flex-1 overflow-y-auto pb-20 md:pb-4 divide-y divide-zinc-100 dark:divide-zinc-800/60">
              {activeTab === 'chats' ? (
                filteredChats.length === 0 ? (
                  <div className="px-6 py-12 text-center space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-teal-700/10 text-teal-700 dark:text-teal-400 flex items-center justify-center mx-auto">
                      <Lock className="w-6 h-6" />
                    </div>
                    <h2 className="text-sm font-semibold">No conversations yet</h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                      Start an end-to-end encrypted direct chat or create a group with your contacts.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowNewChatModal(true)}
                      className="inline-flex items-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white px-4 py-2.5 text-xs font-semibold min-h-[44px]"
                    >
                      <Plus className="w-4 h-4" />
                      <span>New Conversation</span>
                    </button>
                  </div>
                ) : (
                  filteredChats.map((chat) => {
                    const title = getChatDisplayTitle(chat);
                    const peer = getChatPeer(chat);
                    const unread = isChatUnread(chat);
                    const selected = activeChatId === chat.id;
                    const isLockedChat =
                      securityConfig.passcodeEnabled &&
                      securityConfig.lockedChatIds.includes(chat.id) &&
                      !unlockedChatIds.includes(chat.id);
                    const preview = isLockedChat
                      ? 'Protected conversation · Tap to unlock'
                      : chatPreviews[chat.id] ||
                        (chat.lastMessageType === 'none'
                          ? 'Encrypted channel ready'
                          : 'Encrypted message');
                    const timeStr = formatChatListTime(
                      chat.lastMessageAt?.toMillis() || chat.createdAt?.toMillis() || 0
                    );

                    return (
                      <button
                        key={chat.id}
                        type="button"
                        onClick={() => handleSelectChat(chat.id)}
                        className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors min-h-[70px] ${
                          selected
                            ? 'bg-teal-50/85 dark:bg-teal-950/35'
                            : 'hover:bg-zinc-50 dark:hover:bg-[#161D22]/60'
                        }`}
                      >
                        <Avatar
                          name={title}
                          photoURL={peer?.photoURL}
                          isGroup={chat.type === 'group'}
                          isOnline={Boolean(peer?.isOnline)}
                          size="lg"
                        />

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold truncate flex items-center gap-1.5">
                              {isLockedChat && (
                                <Lock className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                              )}
                              <span className="truncate">{title}</span>
                            </span>
                            <span
                              className={`text-[11px] font-mono tabular-nums shrink-0 ${
                                unread
                                  ? 'text-teal-700 dark:text-teal-400 font-semibold'
                                  : 'text-zinc-400 dark:text-zinc-500'
                              }`}
                            >
                              {timeStr}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            <span
                              className={`text-xs truncate ${
                                unread
                                  ? 'text-zinc-900 dark:text-zinc-100 font-medium'
                                  : 'text-zinc-500 dark:text-zinc-400'
                              }`}
                            >
                              {!isLockedChat && chat.lastMessageSenderId === user.uid ? 'You: ' : ''}
                              {preview}
                            </span>
                            {unread && (
                              <span className="w-2.5 h-2.5 rounded-full bg-teal-600 shrink-0" aria-label="Unread" />
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )
              ) : (
                // Contacts Directory + Phone Contact Sync Tab
                <div>
                  <ContactSyncPanel
                    myPhoneNumber={privateInfo.phoneNumber}
                    syncedContacts={syncedContacts}
                    directoryByUid={directoryByUid}
                    onSyncEntries={(entries) => syncPhoneContacts(user.uid, entries)}
                    onDeleteSyncedContact={(id) => deleteSyncedContact(user.uid, id)}
                    onStartChat={handleStartDirectChat}
                    onOpenSettingsForPhone={() => setActiveTab('settings')}
                    onOpenPermissionsModal={() => setShowPermissionsModal(true)}
                  />

                  <div className="px-4 pt-2 pb-1.5 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                    Orvia Directory ({otherContacts.length})
                  </div>
                  {otherContacts
                    .filter((c) =>
                      c.displayName.toLowerCase().includes(searchQuery.toLowerCase()) ||
                      c.about.toLowerCase().includes(searchQuery.toLowerCase())
                    )
                    .map((contact) => (
                      <button
                        key={contact.uid}
                        type="button"
                        onClick={() => handleStartDirectChat(contact)}
                        className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-zinc-50 dark:hover:bg-[#161D22]/60 transition-colors min-h-[64px]"
                      >
                        <Avatar
                          name={contact.displayName}
                          photoURL={contact.photoURL}
                          isOnline={Boolean(contact.isOnline)}
                          size="lg"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold truncate">
                              {contact.displayName}
                            </span>
                            {contact.isOnline && (
                              <span className="text-[11px] text-teal-700 dark:text-teal-400 shrink-0">
                                Online
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                            {contact.about}
                          </div>
                        </div>
                      </button>
                    ))}
                </div>
              )}
            </div>
          </section>

          {/* Main Conversation Pane */}
          <main
            className={`${
              activeChatId ? 'flex' : 'hidden md:flex'
            } flex-1 flex-col min-w-0 min-h-0 bg-chat-canvas relative`}
          >
            {activeChat ? (
              <>
                {/* Conversation Top Bar */}
                <header className="flex items-center justify-between gap-3 px-3 sm:px-5 py-2.5 border-b border-zinc-200/80 dark:border-zinc-800/80 bg-white/88 dark:bg-[#0F1418]/90 backdrop-blur-md shrink-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveChatId(null);
                        setShowDetailsDrawer(false);
                      }}
                      aria-label="Back to chats"
                      className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                    >
                      <ArrowLeft className="w-5 h-5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowDetailsDrawer((v) => !v)}
                      className="flex items-center gap-3 min-w-0 text-left py-1 rounded-xl"
                    >
                      <Avatar
                        name={getChatDisplayTitle(activeChat)}
                        photoURL={getChatPeer(activeChat)?.photoURL}
                        isGroup={activeChat.type === 'group'}
                        isOnline={Boolean(getChatPeer(activeChat)?.isOnline)}
                        size="md"
                      />
                      <div className="min-w-0">
                        <h2 className="text-sm sm:text-base font-semibold truncate font-display">
                          {getChatDisplayTitle(activeChat)}
                        </h2>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate flex items-center gap-1.5">
                          <Lock className="w-3 h-3 text-teal-700 dark:text-teal-400 shrink-0" />
                          <span className="truncate">
                            {activeChat.type === 'group'
                              ? `${activeChat.memberUids.length} members · End-to-end encrypted`
                              : getChatPeer(activeChat)?.isOnline
                              ? 'Online · End-to-end encrypted'
                              : 'End-to-end encrypted'}
                          </span>
                        </div>
                      </div>
                    </button>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowDetailsDrawer((v) => !v)}
                      aria-label="Chat details and encryption info"
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                    >
                      <Info className="w-5 h-5" />
                    </button>
                  </div>
                </header>

                {/* Messages Feed */}
                <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-5 space-y-2.5">
                  <div className="flex justify-center pb-3">
                    <div className="inline-flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-400 text-center">
                      <ShieldCheck className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                      <span>
                        Messages, voice notes, media, and apps are end-to-end encrypted on your devices.
                      </span>
                    </div>
                  </div>

                  {combinedMessages.map((msg) => (
                    <MessageBubble
                      key={msg.id}
                      message={msg}
                      isMine={msg.senderId === user.uid}
                      isGroup={activeChat.type === 'group'}
                      sender={directoryByUid[msg.senderId]}
                      deliveryStatus={getMessageDeliveryStatus(msg)}
                      lowDataMode={privateInfo.lowDataMode}
                      onResolveAttachment={handleResolveAttachment}
                      onReply={(m) => setReplyTo(m)}
                      onDelete={(id) =>
                        deleteEncryptedMessage(
                          activeChat.id,
                          id,
                          msg.attachmentId,
                          msg.payload.chunkIds
                        )
                      }
                      onOpenImage={(url, title) => setLightboxImage({ url, title })}
                    />
                  ))}
                  <div ref={messagesEndRef} />
                </div>

                {/* Reply Preview Banner */}
                {replyTo && (
                  <div className="px-4 py-2 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0F1418] flex items-center justify-between gap-3">
                    <div className="min-w-0 text-xs">
                      <div className="font-semibold text-teal-700 dark:text-teal-400">
                        Replying to{' '}
                        {replyTo.senderId === user.uid
                          ? 'yourself'
                          : directoryByUid[replyTo.senderId]?.displayName || 'Member'}
                      </div>
                      <div className="text-zinc-500 dark:text-zinc-400 truncate">
                        {replyTo.payload.text ||
                          replyTo.payload.fileName ||
                          (replyTo.type === 'voice' ? 'Voice message' : 'Attachment')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      aria-label="Cancel reply"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Bottom Message Composer */}
                <footer className="relative border-t border-zinc-200/80 dark:border-zinc-800/80 bg-white/95 dark:bg-[#0F1418]/95 backdrop-blur-md px-3 sm:px-5 py-2.5 pb-safe shrink-0">
                  {showAttachMenu && (
                    <div className="absolute bottom-20 left-3 sm:left-4 z-30 w-[calc(100vw-24px)] max-w-sm rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0F1418] shadow-2xl p-2 grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={handleOpenCamera}
                        className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium hover:bg-zinc-100 dark:hover:bg-[#161D22] min-h-[46px] text-left"
                      >
                        <Camera className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                        <span className="truncate">Camera</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => mediaInputRef.current?.click()}
                        className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium hover:bg-zinc-100 dark:hover:bg-[#161D22] min-h-[46px] text-left"
                      >
                        <ImageIcon className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                        <span className="truncate">Photos & Video</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => audioInputRef.current?.click()}
                        className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium hover:bg-zinc-100 dark:hover:bg-[#161D22] min-h-[46px] text-left"
                      >
                        <Music className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                        <span className="truncate">Voice & Audio</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => docInputRef.current?.click()}
                        className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium hover:bg-zinc-100 dark:hover:bg-[#161D22] min-h-[46px] text-left"
                      >
                        <FileText className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                        <span className="truncate">Documents</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => appInputRef.current?.click()}
                        className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium hover:bg-zinc-100 dark:hover:bg-[#161D22] min-h-[46px] text-left"
                      >
                        <Package className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                        <span className="truncate">Applications</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => anyFileInputRef.current?.click()}
                        className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium hover:bg-zinc-100 dark:hover:bg-[#161D22] min-h-[46px] text-left"
                      >
                        <FolderOpen className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                        <span className="truncate">Any File (8 MB)</span>
                      </button>
                    </div>
                  )}

                  <input
                    ref={mediaInputRef}
                    type="file"
                    accept="image/*,video/*"
                    multiple
                    onChange={handleSelectAttachment()}
                    className="hidden"
                  />
                  <input
                    ref={audioInputRef}
                    type="file"
                    accept="audio/*"
                    onChange={handleSelectAttachment('voice')}
                    className="hidden"
                  />
                  <input
                    ref={docInputRef}
                    type="file"
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.rtf,.md,.json,.zip"
                    onChange={handleSelectAttachment('file')}
                    className="hidden"
                  />
                  <input
                    ref={appInputRef}
                    type="file"
                    accept=".apk,.apks,.xapk,.aab,.ipa,.exe,.msi,.dmg,.pkg,.deb,.appimage,.zip"
                    onChange={handleSelectAttachment('app')}
                    className="hidden"
                  />
                  <input
                    ref={anyFileInputRef}
                    type="file"
                    onChange={handleSelectAttachment()}
                    className="hidden"
                  />

                  {recordingVoice ? (
                    <VoiceRecorderBar
                      lowDataMode={privateInfo.lowDataMode}
                      onSendVoice={handleSendVoice}
                      onCancel={() => setRecordingVoice(false)}
                    />
                  ) : (
                    <form onSubmit={handleSendText} className="flex items-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowAttachMenu((v) => !v)}
                        aria-label="Share photos, videos, documents, or applications"
                        className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors shrink-0 ${
                          showAttachMenu
                            ? 'bg-teal-700 text-white dark:bg-teal-600'
                            : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <Paperclip className="w-5 h-5" />
                      </button>

                      <button
                        type="button"
                        onClick={handleOpenCamera}
                        aria-label="Open camera for photo or video"
                        className="hidden sm:flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 shrink-0"
                      >
                        <VideoIcon className="w-5 h-5" />
                      </button>

                      <input
                        type="text"
                        value={draftText}
                        onChange={(e) => setDraftText(e.target.value)}
                        placeholder={
                          privateInfo.lowDataMode
                            ? 'Encrypted message (Low Data)...'
                            : 'Encrypted message...'
                        }
                        maxLength={4000}
                        className="flex-1 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#161D22] px-4 py-2.5 text-[15px] min-h-[44px] focus:outline-none focus:border-teal-600"
                      />

                      {draftText.trim() ? (
                        <button
                          type="submit"
                          disabled={sendingMessage}
                          aria-label="Send encrypted message"
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-60 text-white transition-colors shrink-0"
                        >
                          <Send className="w-5 h-5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleStartVoiceNote}
                          aria-label="Record encrypted voice note"
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white transition-colors shrink-0"
                        >
                          <Mic className="w-5 h-5" />
                        </button>
                      )}
                    </form>
                  )}
                </footer>

                {showDetailsDrawer && (
                  <GroupManagementDrawer
                    chat={activeChat}
                    members={activeMembers}
                    directoryByUid={directoryByUid}
                    allContacts={otherContacts}
                    myIdentity={identity}
                    isMuted={Boolean(myActiveMember?.muted)}
                    isChatLocked={securityConfig.lockedChatIds.includes(activeChat.id)}
                    passcodeEnabled={securityConfig.passcodeEnabled}
                    onToggleChatLock={() => handleToggleChatLock(activeChat.id)}
                    onClose={() => setShowDetailsDrawer(false)}
                    onToggleMute={() =>
                      toggleChatMute(activeChat.id, user.uid, !myActiveMember?.muted)
                    }
                    onUpdateGroup={(name, desc) =>
                      updateGroupMetadata(activeChat.id, name, desc)
                    }
                    onAddMember={async (peer) => {
                      const roomKey = await getActiveRoomKey();
                      if (!roomKey) throw new Error('Missing room key.');
                      await addMemberToGroup(activeChat, identity, roomKey, peer);
                    }}
                    onRemoveMember={(uid) =>
                      removeGroupMemberAndRotateKey(activeChat, identity, uid, directoryByUid)
                    }
                    onToggleAdmin={(uid, makeAdmin) =>
                      toggleGroupAdminRole(activeChat, uid, makeAdmin)
                    }
                    onLeaveGroup={async () => {
                      await leaveGroupChat(activeChat, user.uid);
                      setShowDetailsDrawer(false);
                      setActiveChatId(null);
                    }}
                  />
                )}
              </>
            ) : (
              // Empty Desktop Workspace State
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                <div className="rounded-3xl border border-zinc-200/80 dark:border-zinc-800/80 bg-white/90 dark:bg-[#0F1418]/90 backdrop-blur-md p-8 sm:p-10 max-w-md shadow-xs">
                  <div className="flex justify-center">
                    <OrviaMark className="w-14 h-14" />
                  </div>
                  <h2 className="mt-5 text-xl font-bold font-display [text-wrap:balance]">
                    Orvia End-to-End Encrypted Workspace
                  </h2>
                  <p className="mt-2.5 text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    Select a conversation on the left or start a new encrypted direct chat or group. Voice notes, photos, videos, documents, and apps are sealed on your device before upload.
                  </p>
                  <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => setShowNewChatModal(true)}
                      className="inline-flex items-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white px-5 py-2.5 text-sm font-semibold min-h-[44px]"
                    >
                      <Plus className="w-4 h-4" />
                      <span>New Conversation</span>
                    </button>
                    <PWAInstallButton />
                  </div>
                </div>
              </div>
            )}
          </main>
        </div>
      )}

      {/* Mobile Bottom Tab Bar (Hidden inside an active mobile chat so 100% of screen is usable) */}
      {(!activeChatId || activeTab === 'settings') && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 z-30 grid grid-cols-3 items-center h-16 pb-safe bg-white/90 dark:bg-[#0F1418]/90 backdrop-blur-md border-t border-zinc-200 dark:border-zinc-800"
        >
          <button
            type="button"
            onClick={() => {
              setActiveTab('chats');
              setActiveChatId(null);
            }}
            className={`flex flex-col items-center justify-center h-full ${
              activeTab === 'chats'
                ? 'text-teal-700 dark:text-teal-400'
                : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            <MessageSquare className="w-5 h-5" />
            <span className="text-[11px] font-medium mt-0.5">Chats</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('contacts');
              setActiveChatId(null);
            }}
            className={`flex flex-col items-center justify-center h-full ${
              activeTab === 'contacts'
                ? 'text-teal-700 dark:text-teal-400'
                : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            <Users className="w-5 h-5" />
            <span className="text-[11px] font-medium mt-0.5">Contacts</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('settings');
              setActiveChatId(null);
            }}
            className={`flex flex-col items-center justify-center h-full ${
              activeTab === 'settings'
                ? 'text-teal-700 dark:text-teal-400'
                : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            <Settings className="w-5 h-5" />
            <span className="text-[11px] font-medium mt-0.5">Settings</span>
          </button>
        </nav>
      )}

      {/* New Chat / Group Modal */}
      {showNewChatModal && (
        <NewChatModal
          contacts={otherContacts}
          onClose={() => setShowNewChatModal(false)}
          onStartDirectChat={handleStartDirectChat}
          onCreateGroup={handleCreateGroup}
        />
      )}

      {/* Image Lightbox */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex flex-col items-center justify-center p-4"
        >
          <div className="w-full max-w-4xl flex items-center justify-between text-white pb-3">
            <span className="text-sm font-medium truncate">{lightboxImage.title}</span>
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-white/10"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <img
            src={lightboxImage.url}
            alt={lightboxImage.title}
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[82vh] max-w-full rounded-2xl object-contain"
          />
        </div>
      )}

      {/* Offline Indicator */}
      {!isOnline && (
        <div className="fixed bottom-20 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>Offline · Cached messages available</span>
        </div>
      )}

      {/* Mobile Sync & Permissions Modal */}
      {showPermissionsModal && !isAppLocked && (
        <MobilePermissionsModal
          onClose={async () => {
            setShowPermissionsModal(false);
            if (user && !securityConfig.permissionsPrompted) {
              const updated: AppSecurityConfig = {
                ...securityConfig,
                permissionsPrompted: true,
              };
              setSecurityConfig(updated);
              await saveSecurityConfig(updated);
            }
          }}
          onNotificationsGranted={async () => {
            await updateUserSettings(user.uid, { notificationsEnabled: true });
          }}
          onOpenContactSync={() => {
            setActiveTab('contacts');
            setActiveChatId(null);
          }}
        />
      )}

      {/* Live Camera & Encrypted Video Recorder Modal */}
      {showCameraModal && activeChat && (
        <VideoRecorderModal
          lowDataMode={privateInfo.lowDataMode}
          onSendPhoto={(file) => sendEncryptedAttachmentFile(file, 'image')}
          onSendVideo={handleSendCapturedVideo}
          onClose={() => setShowCameraModal(false)}
        />
      )}

      {/* Toast Error */}
      {toastError && (
        <div className="fixed top-4 right-4 z-50 max-w-sm flex items-center justify-between gap-3 rounded-xl bg-rose-600 px-4 py-3 text-xs font-medium text-white shadow-lg">
          <span>{toastError}</span>
          <button
            type="button"
            onClick={() => setToastError(null)}
            className="p-1 rounded hover:bg-white/20"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Background Privacy Shield / App Lock / Protected Chat Gate */}
      {(isBackgroundHidden || isAppLocked || pendingUnlockChatId) && (
        <AppLockOverlay
          mode={isAppLocked ? 'app' : pendingUnlockChatId ? 'chat' : 'privacy'}
          chatTitle={
            pendingUnlockChatId
              ? (() => {
                  const target = chats.find((c) => c.id === pendingUnlockChatId);
                  return target ? getChatDisplayTitle(target) : undefined;
                })()
              : undefined
          }
          lockoutUntil={securityConfig.lockoutUntil}
          failedAttempts={securityConfig.failedAttempts}
          onVerifyPasscode={handleVerifyPasscodeAttempt}
          onCancel={pendingUnlockChatId ? () => setPendingUnlockChatId(null) : undefined}
          onSignOut={() => signOut(auth)}
        />
      )}
    </div>
  );
}
