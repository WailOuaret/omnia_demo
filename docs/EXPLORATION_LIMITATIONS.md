# Remaining genuine limitations (exploration release)

1. No full-graph canvas for large KGs (CoDEx-L, WN18RR, FB15K-237); Overview is hub-sampled 1-hop only.
2. TransE scores for V1 top-B are mostly absent (11/1800 overlap with S7 pool); keep/filter flags not recorded.
3. LLM traces only for top-40 OMNIA+; CoDEx-L has no structural/LLM campaign outputs.
4. Recorded adaptation playback exists for CoDEx-M only (36 runs); session reviews never train models.
5. V5 calibrated_signed per-triple scores and paper +2.09 pp source remain missing (aggregate-only where present).
6. Entity labels unavailable for Freebase/WordNet ids in some datasets (IDs shown).
7. Public Render sessions are ephemeral across redeploys.
