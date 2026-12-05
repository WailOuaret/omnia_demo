# Demo walkthrough — OMNIA+ICDE local interactive demo

Two guided scenarios on real data. Each step says what to click, what appears and what to say. Screenshot numbers refer to `icde_evidence/screenshots/icde/`.

## 0. Start (once)

Three local processes, all from the worktree `omnia-demo-icde-local`:

```powershell
# 1. backend with the ICDE API (port 8011)
$env:OMNIA_ICDE_ENABLE = "1"
$env:OMNIA_ICDE_OLLAMA_HOST = "[::1]:11434"   # only while a WSL Ollama holds 127.0.0.1:11434, see LOCAL_DEMO_STATUS.md
python scripts/run_backend_server.py --host 127.0.0.1 --port 8011

# 2. frontend (production build served with an API proxy, port 5181)
cd frontend
npx vite build
$env:OMNIA_API_TARGET = "http://127.0.0.1:8011"
npx vite preview --port 5181 --strictPort --host 127.0.0.1

# 3. Ollama with mistral:latest, for the live LLM step only
ollama serve
```

Open **http://127.0.0.1:5181/icde?icde=1**. The `?icde=1` opt-in is remembered in the browser. `?icde=0` clears it, and `/paper-demo` and `/workbench` are unchanged.

Before presenting, check the header: a yellow **local preview** badge, and in the dataset picker each dataset with its capability badges.

## Scenario 1 — explore and validate missing candidates (WD-singer, sparse)

| # | Do | You see | Say |
|---|---|---|---|
| 1 | Dataset picker → **WD-singer** (badge `sparse`). | Seed neighbourhood of the head of the best-ranked OMNIA+ candidate (01). | "A sparse Wikidata subgraph: 15,906 training triples, 10,282 entities." |
| 2 | Type a singer's name or a Q-id in the entity search box ("Label or id"); use arrow keys and Enter. | Exact matches first. Same label, different ids are listed separately with their id (02). | |
| 3 | **2 hops**. Optionally filter relations or direction. | Capped graph (60 nodes / 120 edges by default); `+n` badges mark omitted neighbours (03). | "The cap is for display only; it never changes the archived budgets." |
| 4 | Scope entities **Displayed**, then **Prepared results**. Method **Compare**. | Archived campaign candidates touching this scope, with global ranks. Dashed edges: blue in both, purple OMNIA+ only, orange OMNIA only (04). | "This is exactly what the campaign produced, labelled PREPARED REPLAY." |
| 5 | Method **OMNIA+**, click the first candidate. | **Why was it generated?** L0 cluster witnesses (heads sharing a relation–tail) and/or the L1 rule with confidence, support and observed paths (05). | "Every witness is an observed training edge, recomputed from the training graph only." |
| 6 | **Run live (local)**. | Same scope recomputed here with the research code; labelled LIVE LOCAL RUN, with progress and Cancel (06). | "Rules are learned on the full observed graph; the scope only filters which candidates are returned, so this is an exact subset of the full run (60/60 equivalence checks)." |
| 7 | Click a graph node → **Isolate**, **Show more neighbours** or **Collapse**. | Node inspector with degree and relations (07). | |
| 8 | Step 2 **Structural validation** → **Score with local reproduction**. | Recorded campaign scores where they exist; local-reproduction scores labelled LOCAL_REPRODUCTION and illustrative (08). | "The local reproduction agrees poorly with the recorded run (Spearman 0.127), so we show it only as an illustration." |
| 9 | Step 3 **Semantic validation** → set budget to 10 → **Validate next 10 live**. | Recorded verdicts next to live mistral verdicts, each labelled with the model; failures show **call failed** with the error, never a verdict (09, 09b). | "Same prompt and parser as the campaign; on WD-singer, 10 of 10 live verdicts matched the recorded ones. That shows the live path works, not that the LLM is accurate." |

## Scenario 2 — refine the graph through feedback (CoDEx-M)

| # | Do | You see | Say |
|---|---|---|---|
| 1 | Dataset picker → **CoDEx-M** (badge `learn live`). **Prepared results**. | Archived candidates for the seed. | |
| 2 | Click candidates and decide: **Accept**, **Accept**, **Reject**, **Reject**, **Uncertain**. **Correct…** opens a form for a replacement triple. | Accepted edges turn solid green, rejected dotted red; the decision bar repeats that recording is not learning (10). | "Recording a decision changes the overlay, not the model." |
| 3 | Step 4 **Graph refinement**. | Session decisions, audit history, export (JSON/CSV), undo and reset (11). | |
| 4 | **Undo** once, then **Learn from my 4 decision(s)**. | Before/after on reviewed triples, frozen unreviewed probes and held-out D_dev AP; parameter sha256 before → after; independent NumPy rescoring check (12). | "This is the validated signed objective, unmodified, with fixed normalization. With only four decisions the AP change is small and can be negative — we report it as measured." |
| 5 | **Validated protocol (100 labelled reviews)**. | Same objective on 100 labelled reviews from the protocol's review split (13). | "This is the protocol-sized run. One review seed on this machine; the paper's multi-seed number was measured on another checkpoint and is not claimed here." |
| 6 | Add or change any decision. | The learning result is marked **stale**. | |

Uncertain-only or empty sessions cannot start learning (the button explains why). On every dataset except CoDEx-M, learning shows UNAVAILABLE with the reason; decisions are still recorded and exported.

## Evaluation Performance

Header button **Evaluation Performance** (14, 15):

- Hits@200 and recall@200 per dataset and method, recomputed from the imported files next to the recorded values.
- `negative result` flags where OMNIA+ is below OMNIA, or S7 below OMNIA+, at the same budget; the summary sentence names those datasets.
- CoDEx-L S7 is **missing**, not zero.

## If something fails during the demo

| Symptom | Meaning | What to do |
|---|---|---|
| Dataset shows **integrity failed** | An imported file no longer matches its manifest sha256. | Choose another dataset; re-run `scripts/import_icde_artifacts.py` afterwards. |
| LLM step **UNAVAILABLE** or **call failed** | Ollama not running, model not installed, or the GPU is full. | Say so; the recorded verdicts are still shown. Retry with the same button once the GPU is free. |
| Learning **UNAVAILABLE** | Dataset is not CoDEx-M. | Expected; switch to CoDEx-M for scenario 2. |
| Live run slow on a large dataset | The first live run per dataset builds the global rule index (CoDEx-L about 9 s on this machine). | Use **Cancel**, or show the prepared results. |
