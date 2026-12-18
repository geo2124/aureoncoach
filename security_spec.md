# Aureon Ultimate — Security Specification

## 1. Data Invariants
1. Every logged possession and clip note belongs to a `/teams/{teamId}` tenant document whose `ownerId` matches `request.auth.uid`.
2. Users must have `request.auth.token.email_verified == true` for all write operations.
3. All document IDs (`teamId`, `possessionId`, `noteId`) match `^[a-zA-Z0-9_\-]+$` and are bounded to `<= 128` characters.
4. `ownerId`, `teamId`, and `createdAt` are immutable after creation; `createdAt` / `updatedAt` must equal `request.time`.
5. No unbounded shadow fields are allowed (`hasAll` + `hasOnly` on create; `affectedKeys().hasOnly(...)` on update).

## 2. Dirty Dozen Adversarial Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated Write**: Creating `/teams/t1/possessions/p1` with `auth == null`.
2. **Unverified Email Write**: Creating a possession with `email_verified: false`.
3. **Identity Spoofing**: Creating a possession with `ownerId: "victim_uid"` while signed in as `attacker_uid`.
4. **Cross-Tenant Write**: Writing a possession under `/teams/victim_team/possessions/p1` as `attacker_uid`.
5. **Cross-Tenant List Scraping**: Querying `collection('teams/victim_team/possessions')` as `attacker_uid`.
6. **Shadow / Ghost Field Injection**: Adding `isAdmin: true` or `verified: true` on possession create or update.
7. **Invalid Coverage Enum**: Setting `defensive_coverage: "Zone_Trap"` outside allowed enum values.
8. **Invalid Offense Team**: Setting `offense_team: "REF"`.
9. **Oversized String Poisoning**: Injecting a 2KB string into `ai_suggested_set` or `note`.
10. **ID Poisoning**: Creating `/teams/t1/possessions/bad$id;drop` containing disallowed characters.
11. **Timestamp Forgery**: Setting `createdAt` to a client-supplied past/future timestamp instead of `request.time`.
12. **Immutable Owner Tampering**: Updating a possession or team doc to change `ownerId` or `teamId`.
