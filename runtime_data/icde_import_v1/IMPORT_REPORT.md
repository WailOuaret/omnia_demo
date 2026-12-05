# OMNIA+ICDE artifact import 

Campaign: `C:\Users\wailo\Desktop\omnia folders\omnia-research\omnia-plus-feedback-next\campaigns\demo_readiness_20261201`
Generated: 2026-12-05T03:06:28.981062+00:00

## WD-singer  (WD-singer@5e4343d1ac49)

| Check | Status | Detail |
|---|---|---|
| raw split rows == campaign inventory (screenshot counts) | PASS | {"raw": {"train": 16142, "valid": 2163, "test": 2203}, "inventory": {"train": 16142, "valid": 2163, "test": 2203}} |
| deduplicated split counts == run load_graph counts | PASS | {"dedup": {"train": 15906, "valid": 2147, "test": 2192}, "recorded": {"train": 15906, "dev": 2147, "test": 2192}} |
| local train graph reproduces recorded TransE config_fingerprint | PASS | {"local": "ed1d2c2f8f01a851ec205156e2c433c51bd18234fb93e4f6963286a8a6a55c68", "recorded": "ed1d2c2f8f01a851ec205156e2c433c51bd18234fb93e4f6963286a8a6a55c68"} |
| recomputed eligible reference denominator == recorded hidden | PASS | {"recomputed": 2134, "recorded": 2134} |
| split leakage: valid∩train, test∩train | WARN | {"valid_in_train": 60, "test_in_train": 57} |
| A0_cluster: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| A0_cluster: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| A0_cluster: recomputed hits@B == recorded | PASS | {"recomputed": 7, "recorded": 7} |
| RULE_only: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| RULE_only: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| RULE_only: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| RULE_only: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| RULE_only: recomputed hits@B == recorded | PASS | {"recomputed": 34, "recorded": 34} |
| V1_matched: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| V1_matched: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| V1_matched: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| V1_matched: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| V1_matched: recomputed hits@B == recorded | PASS | {"recomputed": 41, "recorded": 41} |
| S7_adaptive: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| S7_adaptive: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| S7_adaptive: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| S7_adaptive: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| S7_adaptive: recomputed hits@B == recorded | PASS | {"recomputed": 1, "recorded": 1} |
| V1 top-B with recorded TransE score (via S7 pool, same checkpoint) | INFO | {"scored": 0, "of": 200} |
| LLM trace triple == V1 candidates.csv row i | PASS | {"mismatches": 0, "traces": 40, "matched_after_leading_zero_normalisation": 0} |
| LLM inputs that the recorded structural filter would reject | INFO | {"count": 0, "note": "recorded campaign sent V1 top-40 to the LLM in rank order; the structural filter was not applied as a gate. Shown, never hidden."} |

## NELL23K  (NELL23K@d5573443e39f)

| Check | Status | Detail |
|---|---|---|
| raw split rows == campaign inventory (screenshot counts) | PASS | {"raw": {"train": 25445, "valid": 4961, "test": 4952}, "inventory": {"train": 25445, "valid": 4961, "test": 4952}} |
| deduplicated split counts == run load_graph counts | PASS | {"dedup": {"train": 25445, "valid": 4961, "test": 4952}, "recorded": {"train": 25445, "dev": 4961, "test": 4952}} |
| local train graph reproduces recorded TransE config_fingerprint | PASS | {"local": "54e09081d40046f24dd88579873950f3e16a95d3fd0635a0efcebe279a7713a3", "recorded": "54e09081d40046f24dd88579873950f3e16a95d3fd0635a0efcebe279a7713a3"} |
| recomputed eligible reference denominator == recorded hidden | PASS | {"recomputed": 4952, "recorded": 4952} |
| split leakage: valid∩train, test∩train | PASS | {"valid_in_train": 0, "test_in_train": 0} |
| A0_cluster: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| A0_cluster: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| A0_cluster: recomputed hits@B == recorded | PASS | {"recomputed": 9, "recorded": 9} |
| RULE_only: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| RULE_only: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| RULE_only: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| RULE_only: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| RULE_only: recomputed hits@B == recorded | PASS | {"recomputed": 7, "recorded": 7} |
| V1_matched: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| V1_matched: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| V1_matched: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| V1_matched: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| V1_matched: recomputed hits@B == recorded | PASS | {"recomputed": 3, "recorded": 3} |
| S7_adaptive: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| S7_adaptive: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| S7_adaptive: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| S7_adaptive: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| S7_adaptive: recomputed hits@B == recorded | PASS | {"recomputed": 1, "recorded": 1} |
| V1 top-B with recorded TransE score (via S7 pool, same checkpoint) | INFO | {"scored": 3, "of": 200} |
| LLM trace triple == V1 candidates.csv row i | PASS | {"mismatches": 0, "traces": 40, "matched_after_leading_zero_normalisation": 0} |
| LLM inputs that the recorded structural filter would reject | WARN | {"count": 2, "note": "recorded campaign sent V1 top-40 to the LLM in rank order; the structural filter was not applied as a gate. Shown, never hidden."} |

## FB15K-237-10  (FB15K-237-10@8891d60a6eab)

| Check | Status | Detail |
|---|---|---|
| raw split rows == campaign inventory (screenshot counts) | PASS | {"raw": {"train": 27211, "valid": 15624, "test": 18150}, "inventory": {"train": 27211, "valid": 15624, "test": 18150}} |
| deduplicated split counts == run load_graph counts | PASS | {"dedup": {"train": 27211, "valid": 15624, "test": 18150}, "recorded": {"train": 27211, "dev": 15624, "test": 18150}} |
| local train graph reproduces recorded TransE config_fingerprint | PASS | {"local": "ce57fd2e2b470a9dcb31235e83e9d35e01778e277414d334780309452044b075", "recorded": "ce57fd2e2b470a9dcb31235e83e9d35e01778e277414d334780309452044b075"} |
| recomputed eligible reference denominator == recorded hidden | PASS | {"recomputed": 18150, "recorded": 18150} |
| split leakage: valid∩train, test∩train | PASS | {"valid_in_train": 0, "test_in_train": 0} |
| A0_cluster: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| A0_cluster: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| A0_cluster: recomputed hits@B == recorded | PASS | {"recomputed": 7, "recorded": 7} |
| RULE_only: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| RULE_only: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| RULE_only: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| RULE_only: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| RULE_only: recomputed hits@B == recorded | PASS | {"recomputed": 11, "recorded": 11} |
| V1_matched: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| V1_matched: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| V1_matched: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| V1_matched: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| V1_matched: recomputed hits@B == recorded | PASS | {"recomputed": 9, "recorded": 9} |
| S7_adaptive: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| S7_adaptive: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| S7_adaptive: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| S7_adaptive: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| S7_adaptive: recomputed hits@B == recorded | PASS | {"recomputed": 3, "recorded": 3} |
| V1 top-B with recorded TransE score (via S7 pool, same checkpoint) | INFO | {"scored": 0, "of": 200} |
| LLM trace triple == V1 candidates.csv row i | PASS | {"mismatches": 0, "traces": 40, "matched_after_leading_zero_normalisation": 0} |
| LLM inputs that the recorded structural filter would reject | INFO | {"count": 0, "note": "recorded campaign sent V1 top-40 to the LLM in rank order; the structural filter was not applied as a gate. Shown, never hidden."} |

## FB15K-237-20  (FB15K-237-20@ef46934db881)

| Check | Status | Detail |
|---|---|---|
| raw split rows == campaign inventory (screenshot counts) | PASS | {"raw": {"train": 54423, "valid": 16963, "test": 19776}, "inventory": {"train": 54423, "valid": 16963, "test": 19776}} |
| deduplicated split counts == run load_graph counts | PASS | {"dedup": {"train": 54423, "valid": 16963, "test": 19776}, "recorded": {"train": 54423, "dev": 16963, "test": 19776}} |
| local train graph reproduces recorded TransE config_fingerprint | PASS | {"local": "68bda0ca20a4a8736e8432a62855c003173ef3666b1d725efeec1540ebc7263b", "recorded": "68bda0ca20a4a8736e8432a62855c003173ef3666b1d725efeec1540ebc7263b"} |
| recomputed eligible reference denominator == recorded hidden | PASS | {"recomputed": 19776, "recorded": 19776} |
| split leakage: valid∩train, test∩train | PASS | {"valid_in_train": 0, "test_in_train": 0} |
| A0_cluster: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| A0_cluster: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| A0_cluster: recomputed hits@B == recorded | PASS | {"recomputed": 6, "recorded": 6} |
| RULE_only: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| RULE_only: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| RULE_only: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| RULE_only: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| RULE_only: recomputed hits@B == recorded | PASS | {"recomputed": 6, "recorded": 6} |
| V1_matched: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| V1_matched: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| V1_matched: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| V1_matched: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| V1_matched: recomputed hits@B == recorded | PASS | {"recomputed": 12, "recorded": 12} |
| S7_adaptive: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| S7_adaptive: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| S7_adaptive: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| S7_adaptive: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| S7_adaptive: recomputed hits@B == recorded | PASS | {"recomputed": 5, "recorded": 5} |
| V1 top-B with recorded TransE score (via S7 pool, same checkpoint) | INFO | {"scored": 4, "of": 200} |
| LLM trace triple == V1 candidates.csv row i | PASS | {"mismatches": 0, "traces": 40, "matched_after_leading_zero_normalisation": 0} |
| LLM inputs that the recorded structural filter would reject | INFO | {"count": 0, "note": "recorded campaign sent V1 top-40 to the LLM in rank order; the structural filter was not applied as a gate. Shown, never hidden."} |

## FB15K-237-50  (FB15K-237-50@d2eed6754d05)

| Check | Status | Detail |
|---|---|---|
| raw split rows == campaign inventory (screenshot counts) | PASS | {"raw": {"train": 136057, "valid": 17449, "test": 20324}, "inventory": {"train": 136057, "valid": 17449, "test": 20324}} |
| deduplicated split counts == run load_graph counts | PASS | {"dedup": {"train": 136057, "valid": 17449, "test": 20324}, "recorded": {"train": 136057, "dev": 17449, "test": 20324}} |
| local train graph reproduces recorded TransE config_fingerprint | PASS | {"local": "a7ae94740ca18200dbea46191db9483a900cbbe32ffaa2a8c0cca36791f98f37", "recorded": "a7ae94740ca18200dbea46191db9483a900cbbe32ffaa2a8c0cca36791f98f37"} |
| recomputed eligible reference denominator == recorded hidden | PASS | {"recomputed": 20324, "recorded": 20324} |
| split leakage: valid∩train, test∩train | PASS | {"valid_in_train": 0, "test_in_train": 0} |
| A0_cluster: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| A0_cluster: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| A0_cluster: recomputed hits@B == recorded | PASS | {"recomputed": 7, "recorded": 7} |
| RULE_only: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| RULE_only: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| RULE_only: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| RULE_only: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| RULE_only: recomputed hits@B == recorded | PASS | {"recomputed": 2, "recorded": 2} |
| V1_matched: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| V1_matched: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| V1_matched: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| V1_matched: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| V1_matched: recomputed hits@B == recorded | PASS | {"recomputed": 4, "recorded": 4} |
| S7_adaptive: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| S7_adaptive: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| S7_adaptive: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| S7_adaptive: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| S7_adaptive: recomputed hits@B == recorded | PASS | {"recomputed": 3, "recorded": 3} |
| V1 top-B with recorded TransE score (via S7 pool, same checkpoint) | INFO | {"scored": 0, "of": 200} |
| LLM trace triple == V1 candidates.csv row i | PASS | {"mismatches": 0, "traces": 40, "matched_after_leading_zero_normalisation": 0} |
| LLM inputs that the recorded structural filter would reject | INFO | {"count": 0, "note": "recorded campaign sent V1 top-40 to the LLM in rank order; the structural filter was not applied as a gate. Shown, never hidden."} |

## FB15K-237  (FB15K-237@473c0b51ffbb)

| Check | Status | Detail |
|---|---|---|
| raw split rows == campaign inventory (screenshot counts) | PASS | {"raw": {"train": 272115, "valid": 17535, "test": 20466}, "inventory": {"train": 272115, "valid": 17535, "test": 20466}} |
| deduplicated split counts == run load_graph counts | PASS | {"dedup": {"train": 272115, "valid": 17535, "test": 20466}, "recorded": {"train": 272115, "dev": 17535, "test": 20466}} |
| local train graph reproduces recorded TransE config_fingerprint | PASS | {"local": "2743c80cfc7ffb150192596d052a1548369d2649c21c710727b50e24b29920b5", "recorded": "2743c80cfc7ffb150192596d052a1548369d2649c21c710727b50e24b29920b5"} |
| recomputed eligible reference denominator == recorded hidden | PASS | {"recomputed": 20438, "recorded": 20438} |
| split leakage: valid∩train, test∩train | PASS | {"valid_in_train": 0, "test_in_train": 0} |
| A0_cluster: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| A0_cluster: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| A0_cluster: recomputed hits@B == recorded | PASS | {"recomputed": 7, "recorded": 7} |
| RULE_only: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| RULE_only: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| RULE_only: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| RULE_only: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| RULE_only: recomputed hits@B == recorded | PASS | {"recomputed": 7, "recorded": 7} |
| V1_matched: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| V1_matched: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| V1_matched: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| V1_matched: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| V1_matched: recomputed hits@B == recorded | PASS | {"recomputed": 0, "recorded": 0} |
| S7_adaptive: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| S7_adaptive: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| S7_adaptive: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| S7_adaptive: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| S7_adaptive: recomputed hits@B == recorded | PASS | {"recomputed": 5, "recorded": 5} |
| V1 top-B with recorded TransE score (via S7 pool, same checkpoint) | INFO | {"scored": 0, "of": 200} |
| LLM trace triple == V1 candidates.csv row i | PASS | {"mismatches": 0, "traces": 40, "matched_after_leading_zero_normalisation": 0} |
| LLM inputs that the recorded structural filter would reject | INFO | {"count": 0, "note": "recorded campaign sent V1 top-40 to the LLM in rank order; the structural filter was not applied as a gate. Shown, never hidden."} |

## CoDEx-S  (CoDEx-S@ad1d8377e20e)

| Check | Status | Detail |
|---|---|---|
| raw split rows == campaign inventory (screenshot counts) | PASS | {"raw": {"train": 32888, "valid": 1827, "test": 1828}, "inventory": {"train": 32888, "valid": 1827, "test": 1828}} |
| deduplicated split counts == run load_graph counts | PASS | {"dedup": {"train": 32888, "valid": 1827, "test": 1828}, "recorded": {"train": 32888, "dev": 1827, "test": 1828}} |
| local train graph reproduces recorded TransE config_fingerprint | PASS | {"local": "282ae8cb15930a216df895387210bc5a5cf65e727cb4ff07a92deb0fcecc9319", "recorded": "282ae8cb15930a216df895387210bc5a5cf65e727cb4ff07a92deb0fcecc9319"} |
| recomputed eligible reference denominator == recorded hidden | PASS | {"recomputed": 1828, "recorded": 1828} |
| split leakage: valid∩train, test∩train | PASS | {"valid_in_train": 0, "test_in_train": 0} |
| A0_cluster: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| A0_cluster: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| A0_cluster: recomputed hits@B == recorded | PASS | {"recomputed": 12, "recorded": 12} |
| RULE_only: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| RULE_only: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| RULE_only: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| RULE_only: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| RULE_only: recomputed hits@B == recorded | PASS | {"recomputed": 24, "recorded": 24} |
| V1_matched: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| V1_matched: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| V1_matched: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| V1_matched: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| V1_matched: recomputed hits@B == recorded | PASS | {"recomputed": 20, "recorded": 20} |
| S7_adaptive: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| S7_adaptive: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| S7_adaptive: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| S7_adaptive: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| S7_adaptive: recomputed hits@B == recorded | PASS | {"recomputed": 5, "recorded": 5} |
| V1 top-B with recorded TransE score (via S7 pool, same checkpoint) | INFO | {"scored": 3, "of": 200} |
| LLM trace triple == V1 candidates.csv row i | PASS | {"mismatches": 0, "traces": 40, "matched_after_leading_zero_normalisation": 0} |
| LLM inputs that the recorded structural filter would reject | INFO | {"count": 0, "note": "recorded campaign sent V1 top-40 to the LLM in rank order; the structural filter was not applied as a gate. Shown, never hidden."} |

## CoDEx-M  (CoDEx-M@6b933338bf86)

| Check | Status | Detail |
|---|---|---|
| raw split rows == campaign inventory (screenshot counts) | PASS | {"raw": {"train": 185584, "valid": 10310, "test": 10311}, "inventory": {"train": 185584, "valid": 10310, "test": 10311}} |
| deduplicated split counts == run load_graph counts | PASS | {"dedup": {"train": 185584, "valid": 10310, "test": 10311}, "recorded": {"train": 185584, "dev": 10310, "test": 10311}} |
| local train graph reproduces recorded TransE config_fingerprint | PASS | {"local": "369c648f3a4ee5b7574c5023f3af631b95d377342dc0b4d4b2bcc58c10e864d2", "recorded": "369c648f3a4ee5b7574c5023f3af631b95d377342dc0b4d4b2bcc58c10e864d2"} |
| recomputed eligible reference denominator == recorded hidden | PASS | {"recomputed": 10311, "recorded": 10311} |
| split leakage: valid∩train, test∩train | PASS | {"valid_in_train": 0, "test_in_train": 0} |
| A0_cluster: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| A0_cluster: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| A0_cluster: recomputed hits@B == recorded | PASS | {"recomputed": 6, "recorded": 6} |
| RULE_only: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| RULE_only: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| RULE_only: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| RULE_only: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| RULE_only: recomputed hits@B == recorded | PASS | {"recomputed": 48, "recorded": 48} |
| V1_matched: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| V1_matched: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| V1_matched: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| V1_matched: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| V1_matched: recomputed hits@B == recorded | PASS | {"recomputed": 40, "recorded": 40} |
| S7_adaptive: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| S7_adaptive: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| S7_adaptive: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| S7_adaptive: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| S7_adaptive: recomputed hits@B == recorded | PASS | {"recomputed": 3, "recorded": 3} |
| V1 top-B with recorded TransE score (via S7 pool, same checkpoint) | INFO | {"scored": 1, "of": 200} |
| LLM trace triple == V1 candidates.csv row i | PASS | {"mismatches": 0, "traces": 40, "matched_after_leading_zero_normalisation": 0} |
| LLM inputs that the recorded structural filter would reject | INFO | {"count": 0, "note": "recorded campaign sent V1 top-40 to the LLM in rank order; the structural filter was not applied as a gate. Shown, never hidden."} |

## WN18RR  (WN18RR@b708bec18cb6)

| Check | Status | Detail |
|---|---|---|
| raw split rows == campaign inventory (screenshot counts) | PASS | {"raw": {"train": 86835, "valid": 3034, "test": 3134}, "inventory": {"train": 86835, "valid": 3034, "test": 3134}} |
| deduplicated split counts == run load_graph counts | PASS | {"dedup": {"train": 86835, "valid": 3034, "test": 3134}, "recorded": {"train": 86835, "dev": 3034, "test": 3134}} |
| local train graph reproduces recorded TransE config_fingerprint | PASS | {"local": "9e9e6658e9e459524712a952f340164927d0cad2333c51f9f371ee1b18c15acc", "recorded": "9e9e6658e9e459524712a952f340164927d0cad2333c51f9f371ee1b18c15acc"} |
| recomputed eligible reference denominator == recorded hidden | PASS | {"recomputed": 2924, "recorded": 2924} |
| split leakage: valid∩train, test∩train | PASS | {"valid_in_train": 0, "test_in_train": 0} |
| A0_cluster: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| A0_cluster: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| A0_cluster: recomputed hits@B == recorded | PASS | {"recomputed": 5, "recorded": 5} |
| RULE_only: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| RULE_only: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| RULE_only: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| RULE_only: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| RULE_only: recomputed hits@B == recorded | PASS | {"recomputed": 3, "recorded": 3} |
| V1_matched: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| V1_matched: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| V1_matched: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| V1_matched: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| V1_matched: recomputed hits@B == recorded | PASS | {"recomputed": 6, "recorded": 6} |
| S7_adaptive: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| S7_adaptive: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| S7_adaptive: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| S7_adaptive: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| S7_adaptive: recomputed hits@B == recorded | PASS | {"recomputed": 0, "recorded": 0} |
| V1 top-B with recorded TransE score (via S7 pool, same checkpoint) | INFO | {"scored": 0, "of": 200} |
| LLM trace triple == V1 candidates.csv row i | PASS | {"mismatches": 0, "traces": 40, "matched_after_leading_zero_normalisation": 40} |
| LLM prompts used altered identifiers (leading zeros dropped) | WARN | {"count": 40, "impact": "identifier strings in the recorded prompt differ from the KG ids"} |
| LLM inputs that the recorded structural filter would reject | INFO | {"count": 0, "note": "recorded campaign sent V1 top-40 to the LLM in rank order; the structural filter was not applied as a gate. Shown, never hidden."} |

## CoDEx-L  (CoDEx-L@95abbb8f709b)

| Check | Status | Detail |
|---|---|---|
| artifact present: S7_adaptive/COMPLETE.json | MISSING | C:\Users\wailo\Desktop\omnia folders\omnia-research\omnia-plus-feedback-next\campaigns\demo_readiness_20261201\runs_full\CoDEx-L\seed42\S7_adaptive\COMPLETE.json |
| artifact present: S7_adaptive/candidates.csv | MISSING | C:\Users\wailo\Desktop\omnia folders\omnia-research\omnia-plus-feedback-next\campaigns\demo_readiness_20261201\runs_full\CoDEx-L\seed42\S7_adaptive\candidates.csv |
| artifact present: S7_adaptive/result.json | MISSING | C:\Users\wailo\Desktop\omnia folders\omnia-research\omnia-plus-feedback-next\campaigns\demo_readiness_20261201\runs_full\CoDEx-L\seed42\S7_adaptive\result.json |
| artifact present: S7_adaptive/scoring_pool.csv | MISSING | C:\Users\wailo\Desktop\omnia folders\omnia-research\omnia-plus-feedback-next\campaigns\demo_readiness_20261201\runs_full\CoDEx-L\seed42\S7_adaptive\scoring_pool.csv |
| artifact present: full_summary | MISSING | C:\Users\wailo\Desktop\omnia folders\omnia-research\omnia-plus-feedback-next\campaigns\demo_readiness_20261201\runs_full\CoDEx-L\FULL_E2E_SUMMARY.json |
| artifact present: llm_summary | MISSING | C:\Users\wailo\Desktop\omnia folders\omnia-research\omnia-plus-feedback-next\campaigns\demo_readiness_20261201\runs_full\CoDEx-L\llm\LLM_SUMMARY.json |
| artifact present: llm_traces | MISSING | C:\Users\wailo\Desktop\omnia folders\omnia-research\omnia-plus-feedback-next\campaigns\demo_readiness_20261201\runs_full\CoDEx-L\llm\llm_traces.jsonl |
| artifact present: stage_status | MISSING | C:\Users\wailo\Desktop\omnia folders\omnia-research\omnia-plus-feedback-next\campaigns\demo_readiness_20261201\runs_full\CoDEx-L\STAGE_STATUS.json |
| stage status file | MISSING | no STAGE_STATUS.json / FULL_E2E_SUMMARY.json — run incomplete |
| raw split rows == campaign inventory (screenshot counts) | PASS | {"raw": {"train": 551193, "valid": 30622, "test": 30622}, "inventory": {"train": 551193, "valid": 30622, "test": 30622}} |
| graph identity vs run | WARN | no recorded TransE fingerprint (TransE not run) — counts-only verification |
| recomputed eligible reference denominator == recorded hidden | PASS | {"recomputed": 30622, "recorded": 30622} |
| split leakage: valid∩train, test∩train | PASS | {"valid_in_train": 0, "test_in_train": 0} |
| A0_cluster: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| A0_cluster: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| A0_cluster: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| A0_cluster: recomputed hits@B == recorded | PASS | {"recomputed": 1, "recorded": 1} |
| RULE_only: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| RULE_only: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| RULE_only: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| RULE_only: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| RULE_only: recomputed hits@B == recorded | PASS | {"recomputed": 1, "recorded": 1} |
| V1_matched: no duplicate candidates (top-B / pool) | PASS | {"topB": 0, "pool": 0} |
| V1_matched: no observed (training) triple among candidates | PASS | {"topB": 0, "pool": 0} |
| V1_matched: candidate ids in training vocabulary | PASS | {"out_of_vocab_pool_rows": 0} |
| V1_matched: top-B ⊆ scoring pool | PASS | {"topB_not_in_pool": 0} |
| V1_matched: recomputed hits@B == recorded | PASS | {"recomputed": 43, "recorded": 43} |
| V1 top-B with recorded TransE score (via S7 pool, same checkpoint) | INFO | {"scored": 0, "of": 200} |
| LLM traces | MISSING | no llm/llm_traces.jsonl for this dataset |
