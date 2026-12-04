# SAMGROVE Firestore Security Specification

## 1. Data Invariants
1. **Owner-Only User Profiles (`/users/{userId}`)**: A `UserProfile` document can only be read or written by the authenticated owner (`request.auth.uid == userId`). Collection-wide `list` on `/users` is strictly denied.
2. **Preorders (`/preorders/{orderId}`)**: Creation requires `request.auth != null`, `request.auth.token.email_verified == true`, `incoming().uid == request.auth.uid`, and `incoming().status == 'reserved'`. `list` queries are restricted to `resource.data.uid == request.auth.uid`. Once cancelled, terminal state locking prevents reopening.
3. **Public Storefront Catalog & CMS (`/site_content/{docId}`, `/products/{productId}`)**: Storefront visitors may read active CMS copy, payment gateway instructions, and product listings (`get` and `list`). Only verified staff with `content.write` (for `/site_content`) or `products.write` (for `/products`) may create, update, or delete records, and every write must conform strictly to schema bounds (`hasAll` + `hasOnly`, string length caps, non-negative numbers).
4. **Multi-Gateway E-Commerce Orders (`/orders/{orderId}`)**:
   - Creation requires `isVerified()`, `incoming().uid == request.auth.uid`, `incoming().orderStatus == 'pending'`, and `incoming().paymentStatus in ['pending', 'submitted']`.
   - Orders NEVER contain raw full credit/debit card PANs or CVV/CVC fields; `paymentDetails` only allows safe non-sensitive fields (`referenceId`, `senderAccount`, `bankName`, `cardBrand`, `cardLast4`, `notes`).
   - `get` and `list` are strictly restricted to the order owner (`resource.data.uid == request.auth.uid`) OR staff with `orders.read` permission.
   - Customer `update` is restricted strictly to cancelling their own order while `existing().orderStatus == 'pending'` (`affectedKeys().hasOnly(['orderStatus', 'updatedAt'])` and `incoming().orderStatus == 'cancelled'`).
   - Staff updates require `orders.write` (for fulfillment status) or `payments.verify` (for payment status), and `uid`, `orderNumber`, `items`, `subtotal`, `shippingFee`, `totalAmount`, `paymentMethod`, and `createdAt` remain permanently immutable.
5. **Role-Based Access Control (`/staff_roles/{userId}`, `/role_invites/{inviteId}`)**:
   - Bootstrap Super Admin (`srtechcommunication@gmail.com` with `email_verified == true`) and any verified user holding `role == 'super_admin'` in `/staff_roles/$(request.auth.uid)` have full RBAC authority.
   - Non-privileged users cannot read `/staff_roles` collection lists, assign themselves roles, or escalate permissions.
   - Verified invitees can only claim a `/role_invites/{inviteId}` whose `email` matches `request.auth.token.email` and `status == 'pending'`, creating `/staff_roles/$(request.auth.uid)` with the exact `role` and `permissions` specified on that invite (and never `super_admin` via self-claim).
6. **ID Hygiene & Server Timestamps**: All document IDs in single-document rules (`get`, `create`, `update`, `delete`) must satisfy `isValidId()` (`1..128` chars matching `^[a-zA-Z0-9_\-]+$`). All `createdAt` / `updatedAt` timestamps must equal `request.time`.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Order Create**: Creating `/orders/ord1` with `request.auth == null`.
2. **Unverified Email Spoof**: Creating `/orders/ord1` or claiming `/staff_roles/u1` with `email_verified == false`.
3. **Self-Privilege Escalation**: Non-admin user creating `/staff_roles/{ownUid}` with `{ role: "super_admin", permissions: ["roles.manage"] }` without a matching invite or `roles.manage` permission.
4. **Invite Forgery / Mismatched Claim**: User A claiming an invite issued to User B's email, or claiming an invite with expanded permissions not present in `/role_invites/{inviteId}`.
5. **Order Price Tampering on Update**: Customer updating `/orders/{orderId}` to change `totalAmount` from `1999` to `1` or `paymentStatus` to `'verified'`.
6. **Order Status Shortcutting on Create**: Customer creating `/orders/{orderId}` directly with `orderStatus: "delivered"` or `paymentStatus: "verified"`.
7. **Raw Card PAN/CVV Shadow Injection**: Submitting `/orders/{orderId}` with extra keys like `{ cvv: "123", cardNumber: "4111..." }` inside `paymentDetails` or order root.
8. **Cross-User Order Scraping**: Listing `/orders` without `orders.read` permission and without filtering `where('uid', '==', auth.uid)`.
9. **Unauthorized CMS / Gateway Hijack**: Non-staff or catalog-only manager writing `/site_content/payments` to redirect bKash/Nagad/PayPal merchant numbers.
10. **Oversized String DoW Attack**: Writing a 500KB string into `/site_content/main`, `/products/{id}`, or `/orders/{id}` notes.
11. **ID Poisoning**: Creating `/products/../../../etc` or a 500-character document ID.
12. **Terminal State Mutation**: Customer attempting to reopen a cancelled order back to `'pending'` or `'confirmed'`.
