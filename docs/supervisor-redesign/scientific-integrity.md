# Scientific integrity notes

## Archive

- Service mode: `archive`, compute: `disabled`
- Archive id: `6250d0663c3e03ec` · version `icde_archive_v3` · campaign `demo_readiness_20261201`
- Local verification: `http://127.0.0.1:8012/api/icde/archive/v1/health`
- Production (unchanged by this redesign): Hostinger VPS `omnia-icde.179.198.195.101.sslip.io` via Vercel `/api/*`

## Recorded tracks (do not conflate)

| Track | Meaning |
|---|---|
| Generation top-B / pool | OMNIA (A0) vs OMNIA+ (V1) recorded rankings |
| Structural (TransE / S7 pool) | Independent scored sample; keep/filter often **not** recorded |
| Semantic LLM top-40 | Verdicts without structural gate; RAG context not saved |
| Feedback adaptation | CoDEx-M recorded runs; **not** driven by live attendee decisions |

## Known honest gaps (shown as missing, not rejection)

- WD-singer showcase `(Q259379,P22,Q103774)`: generation + LLM; **no** TransE score for that triple
- CoDEx-L: structural/semantic tracks disclosed incomplete
- Filtering decision rarely stored → UI says “Filtering decision not recorded.”
- Reconstructed support paths labelled as reconstructed / not LLM input

## Runtime guarantees

- No new experiments, TransE scoring, LLM calls, rule learning, or embedding updates in the archive UI
- Review overlay is session-isolated; original training graph immutable
- Network allowlist in e2e: archive reads + review only; compute routes return 410
