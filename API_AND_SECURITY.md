# Shared implementation requirements
Derive actor/tenant ID from verified server authentication, not request body. For every REST and socket event check ownership/membership/entitlement. Return intentional400/401/403/404/409 responses without leaking internal data. Validate input sizes, allowed fields, finite numbers, dates, IDs and URLs. Escape text and sanitize rich HTML; never render user strings as trusted HTML/scripts.

Use HTTPS at deployment and appropriate secure session/token handling; CORS is not authorization. Hash passwords with an established password KDF, do not include passwords in demo seeds; create lab credentials during import with a local one-time secret and never reuse real credentials. Rate-limit auth, uploads, messaging and public forms. Keep service-role/payment/mail keys backend-only. Client flags such as isPremium/isFeatured are not authoritative.

For media: private/scope-controlled uploads, type/size/signature checks, random server-owned paths and signed access where required; do not accept another user's uploaded object path. No image files or upload service account is supplied. Define quotas, orphan cleanup, deletion and retention.

Use transactional uniqueness/idempotency for check-ins, orders, time billing, memberships and payments. Frontend success redirects are not payment confirmation; sandbox provider events must be signature-verified with raw body and deduplicated server-side. Revoke entitlements on relevant state changes, and test stale sessions/sockets.

Document schema/indexes, sample-data import, endpoint contracts and error states. Offline starter tests cover isolated functions only; add real DB/concurrency/auth/UI/provider tests for your implementation. No cloud/API credentials or live account access is bundled.
