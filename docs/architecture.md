# Architecture — Kalvi Vaayil v2

```mermaid
flowchart LR
  Web["apps/web (React 19 PWA on Vercel)"] -->|HTTPS / Bearer JWT| LB["Nginx / Render Edge"]
  LB --> API1["apps/api Instance 1"]
  LB --> API2["apps/api Instance 2"]
  LB --> API3["apps/api Instance N"]

  API1 --> Mongo[("MongoDB Atlas\n(kalvi_vaayil + outbox + jobs)")]
  API2 --> Mongo
  API3 --> Mongo

  API1 --> Redis[("Upstash Redis\n(KeyValue + PubSub)")]
  API2 --> Redis
  API3 --> Redis

  Web -->|Signed Direct Upload| Cloud["Cloudinary (StoragePort)"]
  API1 --> Groq["Groq (Primary LLM)"]
  API1 --> Gemini["Gemini (Fallback LLM)"]
```

## Statelessness Guarantees
1. **Sessions:** Stored hashed in MongoDB `auth_sessions` with refresh rotation & reuse detection — works on any instance.
2. **Rate limits & AI circuit breakers:** Stored behind `KeyValuePort` (Upstash Redis in multi-instance deployments).
3. **Recurring jobs:** Coordinated via TTL `SchedulerLease` in MongoDB so *N* instances never double-run a tick.
4. **Files:** Browser uploads directly to Cloudinary using short-lived server-signed tickets; API never touches file bytes.
5. **Async work:** Domain events go into `outbox` and are relayed to `MongoJobQueueAdapter` (`certificate.render`, emails, text extraction).
