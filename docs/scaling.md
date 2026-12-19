# Scaling Playbook — What Breaks First & What We Do

| Bottleneck | Signal | Immediate Action | Scale-Out Path |
|---|---|---|---|
| **API CPU / concurrency** | p95 > 250 ms, high event-loop lag | `docker compose --scale api=3` behind `docker/nginx.conf` | Auto-scale stateless containers on Render / Fly / K8s |
| **MongoDB connection pool** | `pool exhaustion` / slow queries | Tune `maxPoolSize`, audit `explain()` on hot indexes | Upgrade Atlas tier (M0 → M10+), read replicas |
| **File uploads & PDFs** | Memory spikes, Atlas 512 MB cap | Already mitigated: Cloudinary signed direct uploads | Swap `StoragePort` adapter to Cloudflare R2 / S3 |
| **AI provider rate limits** | HTTP 429 spikes | Automatic Groq ↔ Gemini failover + shared circuit breaker | Add OpenAI-compatible backup endpoint, adjust `aiDailyPerUserLimit` |
| **Async job throughput** | Growing `outbox` / `jobs` backlog | Run dedicated worker instances claiming from `JobQueuePort` | Swap `MongoJobQueueAdapter` to BullMQ + Redis or SQS |
| **Hot read endpoints** | High repeated `GET /workshops` load | Add `ETag` + `Cache-Control` + `KeyValuePort` caching | CDN edge caching on public verify & catalog endpoints |

## Multi-Instance Local Proof
```bash
docker compose -f docker/compose.yml up --scale api=3
```
Run `k6 run load/k6-smoke.js` against the load balancer endpoint.
