# Security Specification — EduReport RBAC Firestore Rules

## 1. Data Invariants
1. **Immutable Role Assignment**: Every user profile lives at `/usuarios/{userId}` with `rol` strictly equal to `"asignatura"` or `"titular"`. Once created, `rol` cannot be modified by the user.
2. **Server-Side Titular Code Gate**: Creating `/usuarios/{userId}` with `rol == "titular"` is allowed ONLY if the payload includes `codigoTitular == "Doroty2026"` evaluated inside Firestore Rules (never validated on the client). Accounts with `rol == "asignatura"` must NOT include `codigoTitular`.
3. **Role-Enforced Academic Submissions**: Only users whose `/usuarios/{uid}.rol == "asignatura"` may create `/students` or `/academicRecords`, and the `recipientUid` (or `directorUid`) MUST resolve to an existing `/usuarios/{recipientUid}` with `rol == "titular"`.
4. **Titular-Only Status Consolidation**: Only the receiving `"titular"` (or verified admin) may transition `/academicRecords/{recordId}.status` to `"Revisado"` or `"Incluido en Boletín"`.
5. **Terminal Status Locking**: Once `status == "Incluido en Boletín"`, non-admin updates and deletes are rejected.
6. **Zero PII Directory Exposure**: `/titularesLookup/{emailHash}` keys documents by SHA-256 hash of the lowercase email, forbids `allow list`, and stores no email strings.
7. **Strict Server Timestamps & Bounded Payloads**: `createdAt == request.time` and `updatedAt == request.time` on all writes.

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: `PERMISSION_DENIED`)
1. **Fake Titular Registration**: Creating `/usuarios/{uid}` with `rol: "titular"` and `codigoTitular: "wrong"` -> `PERMISSION_DENIED`.
2. **Missing Titular Code**: Creating `/usuarios/{uid}` with `rol: "titular"` without `codigoTitular` -> `PERMISSION_DENIED`.
3. **Self-Role Escalation**: Updating `/usuarios/{uid}` from `rol: "asignatura"` to `rol: "titular"` -> `PERMISSION_DENIED`.
4. **Titular Sending Academic Record**: User with `rol: "titular"` attempting to create `/academicRecords/{id}` -> `PERMISSION_DENIED`.
5. **Sending to Non-Titular Recipient**: User with `rol: "asignatura"` setting `recipientUid` to another `"asignatura"` user -> `PERMISSION_DENIED`.
6. **Sending to Non-Existent Recipient**: Setting `recipientUid` to an unknown UID -> `PERMISSION_DENIED`.
7. **Identity Spoofing on Academic Record**: Setting `senderUid != request.auth.uid` -> `PERMISSION_DENIED`.
8. **Orphaned Academic Record**: Referencing a non-existent `studentDoc` -> `PERMISSION_DENIED`.
9. **Cross-User Profile Read**: Reading `/usuarios/{otherUid}` -> `PERMISSION_DENIED`.
10. **TitularLookup Scraping**: Listing `/titularesLookup` -> `PERMISSION_DENIED`.
11. **Terminal State Bypass**: Updating a record after `status == "Incluido en Boletín"` as a non-admin -> `PERMISSION_DENIED`.
12. **Blanket List Scraping**: Listing `/academicRecords` without scoping to `senderUid == auth.uid` or `recipientUid == auth.uid` -> `PERMISSION_DENIED`.
13. **Boletines Role & Ownership Gate**: Only verified admins or users with `rol == "titular"` who match `ownerUid == request.auth.uid` may read, list, create, update, or delete `/boletines`, `/boletines/{boletinId}/estudiantes`, `/boletinIndicadores`, and `/boletinConfig`; `asignatura` teachers are denied access.
14. **Master Gate on Student Subcollection**: Creating or updating `/boletines/{boletinId}/estudiantes/{estudianteId}` requires the parent `/boletines/{boletinId}` document to exist and belong to `request.auth.uid` (or `isAdmin()`).
