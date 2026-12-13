# Security Specification & TDD Audit

## 1. Data Invariants
1. **PII Isolation**: User email, settings, and encrypted backups live strictly under `/users/{userId}/private/{docId}` and are readable/writable only by `request.auth.uid == userId`. `/users_public/{userId}` contains no PII.
2. **E2EE Confidentiality**: No plaintext message, filename, or voice note is stored in Firestore; only AES-256-GCM `ciphertext` and `iv`.
3. **Member Gate**: Every subcollection under `/chats/{chatId}` enforces membership against `/chats/{chatId}` via `get()` or `getAfter()`.
4. **Immutable Authorship & Timestamps**: `senderId` and `createdBy` must equal `request.auth.uid` on creation; `createdAt` and `updatedAt` must equal `request.time`.
5. **Key Rotation & Admin Governance**: Only group admins in `adminUids` can mutate group metadata, add/remove members, or rotate `keyVersion` and member `wrappedKeyCiphertext`.
6. **Self-Only Receipts**: A member can only update their own `lastDeliveredAt`, `lastReadAt`, and `muted` fields on `/chats/{chatId}/members/{memberUid}`.

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. **Shadow Field Injection on Public Profile**: `users_public/{uid}` create/update with `{ ..., isAdmin: true }` -> Blocked by `hasOnly(...)`.
2. **PII Cross-Read**: User B attempts `get` on `/users/{userA}/private/info` -> Blocked by `isOwner(userId)`.
3. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts write -> Blocked by `isVerifiedUser()`.
4. **Identity Spoofing in Message**: User A sends message in `/chats/{chatId}/messages/{msgId}` with `senderId: userB` -> Blocked by `incoming().senderId == request.auth.uid`.
5. **Timestamp Backdating**: User A creates message with client `createdAt` in the past -> Blocked by `incoming().createdAt == request.time`.
6. **Resource Exhaustion ID Poisoning**: Creating chat or message with 500-char ID or invalid characters (`../hack`) -> Blocked by `isValidId()`.
7. **Oversized Array / Denial of Wallet**: Creating chat with 50 members in `memberUids` -> Blocked by `memberUids.size() <= 25`.
8. **Non-Member Message Read / List**: User C (not in `memberUids`) queries `/chats/{chatId}/messages` -> Blocked by Master Gate `get(/chats/{chatId})`.
9. **Blanket Chat List Scraping**: User C queries `/chats` without `where('memberUids', 'array-contains', userC)` -> Blocked by `request.auth.uid in existing().memberUids`.
10. **Privilege Escalation in Group Member**: Non-admin User B updates `/chats/{chatId}/members/{userB}` with `{ role: 'admin' }` -> Blocked by Tier 2 `affectedKeys().hasOnly(['lastDeliveredAt', 'lastReadAt', 'muted', 'updatedAt'])`.
11. **Overwrite Another User's Read Receipt**: User A updates `/chats/{chatId}/members/{userB}` `lastReadAt` -> Blocked by `memberUid == request.auth.uid` (and not an allowed admin field).
12. **Attachment List Scraping**: User queries `list` on `/chats/{chatId}/attachments` -> Blocked by `allow list: if false`.
