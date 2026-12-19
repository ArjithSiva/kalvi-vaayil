# ADR 0003: Dedicated MongoDB Atlas Database and Multi-Tenancy

- **Status:** Accepted (Phase 0)
- **Context:** v1 shared an Atlas cluster with other projects, stored 50 MB files in GridFS, and lacked transactions and soft deletes.
- **Decision:**
  - Dedicated MongoDB Atlas project + M0 cluster (`kalvi_vaayil`), `dbName` explicitly set in `mongoose.connect` and verified at boot.
  - `autoIndex: false` in production with an explicit `sync-indexes` script.
  - Multi-tenant data model from day one: `orgId` on tenant-owned documents, `createdAt`, `updatedAt`, `deletedAt`, and `v`.
  - Capacity and uniqueness invariants enforced by unique indexes + MongoDB transactions; domain events written to an `outbox` collection in the same transaction.
- **Consequences:** Clean data isolation, no accidental `test` DB fallback, and atomic consistency for registrations, waitlist promotion, and certificate numbering.
