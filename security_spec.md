# SAMGROVE Firestore Security Specification

## 1. Data Invariants
1. A `Preorder` document cannot be created unless `request.auth != null`, `request.auth.token.email_verified == true`, `incoming().uid == request.auth.uid`, and `incoming().status == 'reserved'`.
2. `UserProfile` documents at `/users/{userId}` can only be read or written by the authenticated owner (`request.auth.uid == userId`); collection-wide `list` on `/users` is strictly denied to prevent PII enumeration.
3. `Preorder` `list` queries are strictly constrained to `resource.data.uid == request.auth.uid`, preventing cross-user order scraping even if client queries omit filters.
4. `uid`, `customerEmail`, and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
5. Once a `Preorder` transitions from `'reserved'` to `'cancelled'`, terminal state locking blocks all further updates.
6. Every document ID (`userId`, `orderId`) must satisfy `isValidId()` (`1..128` chars matching `^[a-zA-Z0-9_\-]+$`).

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Preorder Create**: `{ uid: "anon", ... }` with `request.auth == null`.
2. **Unverified Email Spoof**: `{ uid: "u1", customerEmail: "u1@example.com", ... }` with `email_verified == false`.
3. **Identity Spoofing on Create**: `{ uid: "victim_uid", ... }` signed in as `"attacker_uid"`.
4. **Shadow Field Injection**: Valid `Preorder` fields plus `{ isAdmin: true, discountOverride: 100 }`.
5. **Client-Forged Timestamp**: Valid `Preorder` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
6. **Status Shortcutting on Create**: Creating a `Preorder` directly with `{ status: "cancelled" }`.
7. **Invalid Quantity Overflow**: Creating a `Preorder` with `{ qty: 9999 }` or `{ qty: -1 }`.
8. **Oversized String DoW Attack**: Creating a `Preorder` with a 500KB `modelName` string.
9. **ID Poisoning**: Creating `/preorders/../../../admin` or a 1,000-character `orderId`.
10. **Cross-User Read/List**: Listing `/preorders` without `.where('uid', '==', auth.uid)` or reading another user's `/users/{otherId}`.
11. **Terminal State Mutation**: Updating a `Preorder` whose existing `status == 'cancelled'` back to `'reserved'`.
12. **Immutable Field Tampering**: Updating a `Preorder` to change `totalAmount` from `1999` to `1`.
