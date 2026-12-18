# Aureon Coach — Multi-Tenant SaaS Security Specification

## 1. Data Invariants
1. Every workspace subcollection document (`possessions`, `rosters`, `coachProfiles`, `folders`, `bins`, `binClips`, `formulas`, `customPositions`) belongs to a parent `/workspaces/{team_account_id}` document whose `ownerId` strictly matches `request.auth.uid`.
2. Coach profiles at `/users/{userId}` contain PII (`email`) and are strictly isolated so only `request.auth.uid == userId` can read or write them (`list` is completely denied).
3. All write operations require `request.auth != null && request.auth.token.email_verified == true`.
4. Every document ID (`userId`, `team_account_id`, `possessionId`, `playerId`, `opponentId`, `folderId`, `binId`, `clipId`, `formulaId`, `positionId`) must satisfy `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, length `1..128`).
5. Every string field has an explicit `.size()` upper bound (Base64 portraits capped at `<= 150000` characters to keep documents safely below Firestore's 1MB limit), and every array has an explicit `.size()` upper bound and type guard.
6. `ownerId`, `team_account_id`, `id`, and `createdAt` are immutable after creation; `createdAt` (on create) and `updatedAt` (on create/update) must equal `request.time`.
7. No ghost/shadow fields are permitted (`hasAll` + `hasOnly` on create, `isValid[Entity](incoming())` + `affectedKeys().hasOnly(...)` on every update).

## 2. Dirty Dozen Adversarial Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated Workspace Write**: Creating `/workspaces/team-lbn/possessions/LIVE-001` with `auth == null`.
2. **Unverified Email Write**: Creating `/workspaces/team-lbn/formulas/cf-1` with `email_verified: false`.
3. **PII Cross-User Read**: Reading `/users/other_coach_uid` or listing `/users` as an authenticated attacker.
4. **Identity Spoofing**: Creating a roster player with `ownerId: "victim_uid"` while authenticated as `attacker_uid`.
5. **Cross-Tenant Subcollection Write**: Creating `/workspaces/victim_ws/bins/bin-1` when `/workspaces/victim_ws.ownerId != request.auth.uid`.
6. **Cross-Tenant List Scraping**: Querying `collection('workspaces/victim_ws/possessions')` as `attacker_uid`.
7. **Shadow / Ghost Field Injection**: Adding `isAdmin: true` or `role: "superadmin"` on workspace, roster, or user create/update.
8. **Invalid Enum Injection**: Setting `defensive_coverage: "Box_And_1"`, `dominantHand: "Both"`, or `coachRole: "SuperAdmin"`.
9. **Oversized Portrait / String Poisoning**: Uploading a 500KB string in `photoDataUrl` (> 150000 chars) or a 2KB string in `name`.
10. **ID Poisoning**: Writing to `/workspaces/team-lbn/rosters/bad$id;drop` with invalid characters.
11. **Timestamp Forgery**: Providing a client-constructed timestamp for `createdAt` or `updatedAt` instead of `request.time`.
12. **Immutable Ownership Tampering**: Updating a possession, roster player, bin, or formula to modify `ownerId`, `team_account_id`, or `createdAt`.
