# Embedding adaptation — diverse release fallback

## Required behaviour

Session-specific TransE updates via verified `calibrated_signed` (`feedback_update_v4`), immutable original checkpoint, real review feedback changing scores of the same unreviewed candidate population.

## Public / production status

| Surface | `session_adaptation_available` | Live `/adapt` |
|---------|--------------------------------|---------------|
| Archive API (VPS Docker `omnia-icde-archive`) | `false` | Forbidden (`FORBIDDEN` pattern includes `/adapt`) → HTTP 410/blocked |
| Vercel lac frontend | consumes archive API | Shows **recorded** Table II / probe playback only |

**Measured blocker:** the production archive service is intentionally compute-disabled. Enabling live `calibrated_signed` on the public VPS would require shipping the research torch stack, mutable session checkpoints, and lifting the FORBIDDEN route guard — out of scope for this integrity remesh and not claimed as successful.

## What is shipped instead

1. Recorded HPC adaptation runs under `adaptation/records.json` (Table II family; method distinct from session `calibrated_signed`).
2. Presenter walkthrough: show Recorded experiment; do **not** claim a live update from a button or fixture.
3. Local-only F06 smoke remains documented under `docs/final-demo-redesign/final_conference_release/F06_local_adaptation_smoke.json` when the research tree + checkpoint are available on the presenter laptop.

## Explicit non-claims

- A UI button or recorded probe plot is **not** a successful live TransE update.
- Session `calibrated_signed` ≠ Table II `feedback_plus_score_distill_no_replay`.
