# ADR 0002: Modular Monolith with Ports and Adapters

- **Status:** Accepted (Phase 0)
- **Context:** The v1 backend mixed Mongoose queries, GridFS calls, `setInterval`, and Groq SDK calls directly inside controllers.
- **Decision:**
  - Organize `apps/api/src/modules/*` as a modular monolith (`routes`, `service`, `repo`, `schema`, `events`). Modules never query another module's collections directly; they call that module's service or emit events via the `outbox`.
  - Isolate infrastructure behind ports (`Storage`, `Mailer`, `JobQueue`, `KeyValue`, `PubSub`, `LlmProvider`, `Clock`, `IdGen`).
  - Option B chosen for `Storage`: Cloudinary signed direct uploads (with in-memory/local adapter for tests).
  - `KeyValue` & `PubSub`: Upstash Redis in shared/multi-instance environments, in-memory fallback in local dev/test.
- **Consequences:** Stateless API instances can scale horizontally (`--scale api=3`) without local disk or in-process state, and any module can be extracted to a standalone service later.
