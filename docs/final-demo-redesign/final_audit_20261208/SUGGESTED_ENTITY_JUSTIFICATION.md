# Suggested and tested entities: justification

Every number below comes from the archive (diverse_regions_v1 cohort) and was checked three ways for every entity of both datasets (`coverage/ALL_ENTITY_COVERAGE_*.csv`): the stored generation pools (rules and their both/rule-only class are complete; clustering candidates are a capped stored sample), an independent recomputation from the cohort file, and the archive API's answer. There were 0 count mismatches and 0 search failures.

| Dataset | Entities | With demo candidates | With stored-pool candidates | Readable label | All candidates filtered out | Appears only as a tail |
|---|---|---|---|---|---|---|
| WD-singer | 10,282 | 1,742 | 4,608 | 10,061 | 424 | 123 |
| NELL23K | 22,925 | 1,720 | 3,229 | 21,878 | 1,411 | 39 |

An entity's scope is every cohort candidate with the entity as head or tail. An entity with candidates in the stored pools but none in the 2,000-candidate cohort shows a true-zero message, not an error.

## 1. Starting points offered by the demo (Suggestions)

The archive offers prepared region seeds whose scope has a *complete workflow*: at least one retained candidate, and a valid semantic verdict for every retained candidate. They are ranked by:

1. number of provenance classes present;
2. both plausible and implausible verdicts present;
3. at least one filtered-out candidate;
4. scope size (capped at 120).

Wikimedia project-maintenance items ("WikiProject …", "… Wikipedia") are no longer offered (change of 2026-12-08); they remain searchable.

### WD-singer

| Entity | Why it is offered | Candidates | Clustering only / Rules only / Both | Retained / Filtered out | Plausible / Implausible |
|---|---|---|---|---|---|
| United Kingdom (`Q145`) | Compare clustering and two-hop rules | 258 | 77 / 133 / 48 | 239 / 19 | 150 / 89 |
| Soviet Union (`Q15180`) | Compare clustering and two-hop rules | 161 | 55 / 34 / 72 | 152 / 9 | 55 / 97 |
| Moscow (`Q649`) | Compare clustering and two-hop rules | 114 | 55 / 3 / 56 | 112 / 2 | 88 / 24 |
| Russian Empire (`Q34266`) | Compare clustering and two-hop rules | 82 | 19 / 14 / 49 | 78 / 4 | 37 / 41 |
| United Kingdom of Great Britain and Ireland (`Q174193`) | Compare clustering and two-hop rules | 57 | 40 / 7 / 10 | 36 / 21 | 11 / 25 |
| Kingdom of the Netherlands (`Q29999`) | Compare clustering and two-hop rules | 26 | 11 / 13 / 2 | 21 / 5 | 16 / 5 |
| Argentina (`Q414`) | Compare clustering and two-hop rules | 26 | 6 / 18 / 2 | 24 / 2 | 14 / 10 |
| Cuba (`Q241`) | Compare clustering and two-hop rules | 9 | 1 / 6 / 2 | 7 / 2 | 1 / 6 |

### NELL23K

| Entity | Why it is offered | Candidates | Clustering only / Rules only / Both | Retained / Filtered out | Plausible / Implausible |
|---|---|---|---|---|---|
| families (amphibian) (`concept_amphibian_families`) | Candidates proposed by two-hop rules | 4 | 0 / 2 / 2 | 2 / 2 | 1 / 1 |
| arthritis (disease) (`concept_disease_arthritis`) | Candidates proposed by two-hop rules | 10 | 0 / 5 / 5 | 10 / 0 | 6 / 4 |
| window (buildingfeature) (`concept_buildingfeature_window`) | Candidates supported by both methods | 17 | 0 / 1 / 16 | 11 / 6 | 0 / 11 |
| tetanus (disease) (`concept_disease_tetanus`) | Candidates proposed by two-hop rules | 8 | 0 / 4 / 4 | 1 / 7 | 1 / 0 |
| j p  arencibia (athlete) (`concept_athlete_j_p__arencibia`) | Candidates proposed by two-hop rules | 3 | 0 / 2 / 1 | 2 / 1 | 0 / 2 |
| problems (disease) (`concept_disease_problems`) | Candidates supported by both methods | 14 | 0 / 2 / 12 | 14 / 0 | 14 / 0 |
| england (country) (`concept_country_england`) | Candidates proposed by clustering | 134 | 134 / 0 / 0 | 127 / 7 | 16 / 111 |
| n2005 (dateliteral) (`concept_dateliteral_n2005`) | Candidates proposed by clustering | 80 | 80 / 0 / 0 | 27 / 53 | 4 / 23 |

## 2. Browser-tested scopes (24 per dataset)

The scopes were selected by `scripts/final_audit_select_scenarios.py`:
- the brief's named entities;
- then one extreme per property (largest scope, most rule-only, most found by both methods, all provenance classes, highest filtered-out share, most implausible, all plausible, single candidate, everything filtered out, tail-only entity, medium, above the 40-node graph cap, small, outside the cohort, no candidate at all);
- then a size-stratified sample.

"Expected" is the archive answer that was verified three ways; the browser test compared it with what the page displays.

### WD-singer

| Scenario | Entity | Kind | Why | Total | C / R / C∪R | Retained / Filtered out | Plausible / Implausible / Uncertain |
|---|---|---|---|---|---|---|---|
| WD_01 | Moscow (`Q649`) | named | requested in the brief (Moscow); 114 candidates in the demo cohort | 114 | 111 / 59 / 114 | 112 / 2 | 88 / 24 / 0 |
| WD_02 | United Kingdom (`Q145`) | named | requested in the brief (United Kingdom); 258 candidates in the demo cohort | 258 | 125 / 181 / 258 | 239 / 19 | 150 / 89 / 0 |
| WD_03 | Argentina (`Q414`) | named | requested in the brief (Argentina); 26 candidates in the demo cohort | 26 | 8 / 20 / 26 | 24 / 2 | 14 / 10 / 0 |
| WD_04 | Violeta Parra (`Q230499`) | named | requested in the brief (Violeta Parra); 2 candidates in the demo cohort | 2 | 1 / 2 / 2 | 0 / 2 | 0 / 0 / 0 |
| WD_05 | Soviet Union (`Q15180`) | largest | largest demo scope (161 candidates) | 161 | 127 / 106 / 161 | 152 / 9 | 55 / 97 / 0 |
| WD_06 | Linda McCartney (`Q228899`) | rule_only | most rule-only candidates (39) | 56 | 17 / 56 / 56 | 44 / 12 | 11 / 33 / 0 |
| WD_07 | Russian Empire (`Q34266`) | both | most candidates found by both methods (49) | 82 | 68 / 63 / 82 | 78 / 4 | 37 / 41 / 0 |
| WD_08 | WikiProject African diaspora (`Q15304953`) | mixed_provenance | all provenance classes present (C-only 57, R-only 9, both 4) | 70 | 61 / 13 / 70 | 65 / 5 | 29 / 36 / 0 |
| WD_09 | You Rock My World (`Q300976`) | filtered_heavy | highest filtered-out share (12/12) | 12 | 0 / 12 / 12 | 0 / 12 | 0 / 0 / 0 |
| WD_10 | United Kingdom of Great Britain and Ireland (`Q174193`) | filtered_mixed | most filtered-out candidates (21) with retained ones too | 57 | 50 / 17 / 57 | 36 / 21 | 11 / 25 / 0 |
| WD_11 | Elektra (`Q726251`) | implausible | most implausible verdicts (23) | 59 | 55 / 8 / 59 | 59 / 0 | 36 / 23 / 0 |
| WD_12 | Philadelphia (`Q1345`) | all_plausible | all retained candidates judged plausible (7/7) | 9 | 4 / 9 / 9 | 7 / 2 | 7 / 0 / 0 |
| WD_13 | Q1010504 (`Q1010504`) | single | single candidate (minimal scope) | 1 | 1 / 0 / 1 | 1 / 0 | 1 / 0 / 0 |
| WD_14 | Wendy Wilson (`Q7982829`) | all_filtered | every candidate filtered out (11); semantic stage must show none sent to the LLM | 11 | 3 / 11 / 11 | 0 / 11 | 0 / 0 / 0 |
| WD_15 | gender gap on Dutch Wikipedia (`Q60687720`) | incoming_only | entity appears only as a tail (out-degree 0, in-degree 55) | 48 | 48 / 0 / 48 | 48 / 0 | 35 / 13 / 0 |
| WD_16 | Andy Gibb (`Q176537`) | medium | medium scope (26) that fits on two pages | 26 | 2 / 26 / 26 | 9 / 17 | 2 / 7 / 0 |
| WD_17 | Belgium (`Q31`) | rules_R | most rule candidates overall (R=22) | 22 | 2 / 22 / 22 | 22 / 0 | 7 / 15 / 0 |
| WD_18 | Anni-Frid Lyngstad (`Q201908`) | small | small scope (8) fitting one page | 8 | 0 / 8 / 8 | 5 / 3 | 4 / 1 / 0 |
| WD_19 | Mark Knopfler (`Q185343`) | outside_cohort | has 8 candidates in the stored generation pools but none in the demo cohort (empty-state wording) | 0 | 0 / 0 / 0 | 0 / 0 | 0 / 0 / 0 |
| WD_20 | Brother, Can You Spare a Dime? (`Q3511835`) | no_candidates | well-connected entity with no generated candidate at all (zero is a true zero, not an error) | 0 | 0 / 0 / 0 | 0 / 0 | 0 / 0 / 0 |
| WD_21 | Kingdom of the Netherlands (`Q29999`) | stratified | size-stratified sample (rank 1 of 1688 by candidate count; 26 candidates) | 26 | 13 / 15 / 26 | 21 / 5 | 16 / 5 / 0 |
| WD_22 | David Hallyday (`Q722660`) | stratified | size-stratified sample (rank 141 of 1688 by candidate count; 4 candidates) | 4 | 1 / 4 / 4 | 1 / 3 | 1 / 0 / 0 |
| WD_23 | Dhaka (`Q1354`) | stratified | size-stratified sample (rank 281 of 1688 by candidate count; 2 candidates) | 2 | 0 / 2 / 2 | 1 / 1 | 1 / 0 / 0 |
| WD_24 | Coleen Nolan (`Q2982426`) | stratified | size-stratified sample (rank 421 of 1688 by candidate count; 2 candidates) | 2 | 0 / 2 / 2 | 0 / 2 | 0 / 0 / 0 |

### NELL23K

| Scenario | Entity | Kind | Why | Total | C / R / C∪R | Retained / Filtered out | Plausible / Implausible / Uncertain |
|---|---|---|---|---|---|---|---|
| NELL_01 | dogs (mammal) (`concept_mammal_dogs`) | named | requested in the brief (dogs); 5 candidates in the demo cohort | 5 | 4 / 5 / 5 | 1 / 4 | 0 / 1 / 0 |
| NELL_02 | flowers (agriculturalproduct) (`concept_agriculturalproduct_flowers`) | named | requested in the brief (flowers); 4 candidates in the demo cohort | 4 | 1 / 4 / 4 | 0 / 4 | 0 / 0 / 0 |
| NELL_03 | window (buildingfeature) (`concept_buildingfeature_window`) | named | requested in the brief (buildingfeature_window); 17 candidates in the demo cohort | 17 | 16 / 17 / 17 | 11 / 6 | 0 / 11 / 0 |
| NELL_04 | baseball (sport) (`concept_sport_baseball`) | named | requested in the brief (baseball); 154 candidates in the demo cohort | 154 | 154 / 0 / 154 | 2 / 152 | 0 / 2 / 0 |
| NELL_05 | moths (insect) (`concept_insect_moths`) | named | requested in the brief (moths); 5 candidates in the demo cohort | 5 | 0 / 5 / 5 | 0 / 5 | 0 / 0 / 0 |
| NELL_06 | families (amphibian) (`concept_amphibian_families`) | named | requested in the brief (families); 4 candidates in the demo cohort | 4 | 2 / 4 / 4 | 2 / 2 | 1 / 1 / 0 |
| NELL_07 | new (book) (`concept_book_new`) | largest | largest demo scope (1137 candidates) | 1137 | 1137 / 0 / 1137 | 8 / 1129 | 0 / 8 / 0 |
| NELL_08 | organisms (animal) (`concept_animal_organisms`) | rule_only | most rule-only candidates (9) | 9 | 0 / 9 / 9 | 0 / 9 | 0 / 0 / 0 |
| NELL_09 | nfl (sportsleague) (`concept_sportsleague_nfl`) | both | most candidates found by both methods (15) | 16 | 15 / 16 / 16 | 0 / 16 | 0 / 0 / 0 |
| NELL_10 | tampa (sportsteam) (`concept_sportsteam_tampa`) | mixed_provenance | all provenance classes present (C-only 1, R-only 1, both 2) | 4 | 3 / 3 / 4 | 0 / 4 | 0 / 0 / 0 |
| NELL_11 | mlb (sportsleague) (`concept_sportsleague_mlb`) | filtered_heavy | highest filtered-out share (16/16) | 16 | 8 / 16 / 16 | 0 / 16 | 0 / 0 / 0 |
| NELL_12 | n2005 (dateliteral) (`concept_dateliteral_n2005`) | filtered_mixed | most filtered-out candidates (53) with retained ones too | 80 | 80 / 0 / 80 | 27 / 53 | 4 / 23 / 0 |
| NELL_13 | england (country) (`concept_country_england`) | implausible | most implausible verdicts (111) | 134 | 134 / 0 / 134 | 127 / 7 | 16 / 111 / 0 |
| NELL_14 | problems (disease) (`concept_disease_problems`) | all_plausible | all retained candidates judged plausible (14/14) | 14 | 12 / 14 / 14 | 14 / 0 | 14 / 0 / 0 |
| NELL_15 | accreditation (academicfield) (`concept_academicfield_accreditation`) | single | single candidate (minimal scope) | 1 | 1 / 0 / 1 | 0 / 1 | 0 / 0 / 0 |
| NELL_16 | nba (sportsleague) (`concept_sportsleague_nba`) | all_filtered | every candidate filtered out (12); semantic stage must show none sent to the LLM | 12 | 11 / 12 / 12 | 0 / 12 | 0 / 0 / 0 |
| NELL_17 | n2006 (dateliteral) (`concept_dateliteral_n2006`) | incoming_only | entity appears only as a tail (out-degree 0, in-degree 229) | 75 | 75 / 0 / 75 | 25 / 50 | 2 / 23 / 0 |
| NELL_18 | n2004 (date) (`concept_date_n2004`) | medium | medium scope (21) that fits on two pages | 21 | 21 / 0 / 21 | 7 / 14 | 1 / 6 / 0 |
| NELL_19 | n2007 (dateliteral) (`concept_dateliteral_n2007`) | above_cap | scope larger than the 40-node graph cap (65) — tests drawn vs total | 65 | 65 / 0 / 65 | 12 / 53 | 0 / 12 / 0 |
| NELL_20 | bills (sportsteam) (`concept_sportsteam_bills`) | rules_R | most rule candidates overall (R=12) | 12 | 12 / 12 / 12 | 3 / 9 | 1 / 2 / 0 |
| NELL_21 | raccoons (arthropod) (`concept_arthropod_raccoons`) | small | small scope (8) fitting one page | 8 | 1 / 8 / 8 | 0 / 8 | 0 / 0 / 0 |
| NELL_22 | trial (academicfield) (`concept_academicfield_trial`) | outside_cohort | has 6 candidates in the stored generation pools but none in the demo cohort (empty-state wording) | 0 | 0 / 0 / 0 | 0 / 0 | 0 / 0 / 0 |
| NELL_23 | american (musicartist) (`concept_musicartist_american`) | no_candidates | well-connected entity with no generated candidate at all (zero is a true zero, not an error) | 0 | 0 / 0 / 0 | 0 / 0 | 0 / 0 / 0 |
| NELL_24 | n2008 (dateliteral) (`concept_dateliteral_n2008`) | stratified | size-stratified sample (rank 1 of 1699 by candidate count; 59 candidates) | 59 | 59 / 0 / 59 | 21 / 38 | 1 / 20 / 0 |

## 3. Notes for presenters

- **WD-singer, United Kingdom / Moscow / Soviet Union / Russian Empire.** Large scopes that mix all three provenance classes and both verdicts. Good for showing clusters (blue) and two-hop rules (orange) side by side.
- **WD-singer, Argentina.** Contains Argentina — diplomatic relation — Belgium. The recorded LLM verdict (implausible) rests on a false statement, so it is a good case for showing why the reviewer, not the LLM, decides.
- **WD-singer, Wendy Wilson; NELL23K, nba.** Every candidate is filtered out. The Semantic stage says that none was sent to the LLM.
- **NELL23K.** The cohort is dominated by clustering candidates (1,725 clustering-only, 142 rule-only, 133 found by both methods), and most candidates are filtered out (1,703 of 2,000). Suggested NELL23K seeds are those with retained candidates and both verdicts.
- **No uncertain verdicts.** Neither dataset's recorded LLM answers contain an uncertain verdict, so the Uncertain filter shows 0.
