# Grading context matrix + decision engine

Goal: AI-assisted grading where the rubric, the sources it is judged against, and the way a score is decided are explicit, editable by the lecturer, and auditable. AI classifies and cites; deterministic code decides scores and routing. Lecturers still release every grade.

## Current state (from code)

- Grading prompt (`/api/ai/draft-evaluation` in `server.ts`) sends only assignment title, max points, and each criterion's title and max points. It ignores `RubricCriterion.levels` (label, points, description), the CPMK, and course materials. `attachedToAI` on files is a course-wide flag, not per assignment.
- Output is one `suggestedScore` plus findings. The model does the arithmetic. `validateAndSanitizeAiDraft`, `computeRubricHash` and the stale-draft checks in `src/shared/gradingRules.ts` already protect against stale or out-of-range results.
- RPS already has CPL, CPMK and Sub-CPMK, and assessment components with `subCpmkCodes`. There is no link from an assignment criterion to an outcome.

## Reference: Gemini Decisions API (read from its docs page, not yet tried)

- Endpoint `POST /v1beta/decisions`, model `gemini-decision-1`. Returns probabilities, not text.
- Question types: `noul` (yes/no probability), `choice` (one of N options with probabilities), `score` (ordered levels, probability-weighted score plus legend). Each answer has `confidence`.
- `criteria` carry level descriptions, which map directly to our `RubricCriterion.levels`.
- Questions are scored independently and share one `input`. Combining answers (weights, ifs, thresholds) is done in our code.
- Only input tokens are billed; output tokens are always 0.
- Not supported: context caching, Batch API, Flex/Priority. Gemini Developer API only. No explanations, no evidence quotes, no determinism guarantee stated.
- Unknown until a spike: pricing page, preview status, quality on Indonesian/German student writing, how well-calibrated its confidence is for essay grading.

## Decision: hybrid

| Concern | Who does it |
|---|---|
| Which level each criterion reaches, with probabilities and confidence | AI classifier (Decisions API where available) |
| Facts: word count, late, attempts, required elements present, language, off-topic, injection flag | deterministic checks plus yes/no AI questions |
| Turning levels into points, caps, penalties, rounding, total | decision engine (plain TypeScript) |
| Routing: suggest, needs review, blocked | decision engine, using confidence thresholds |
| Evidence quotes and student feedback text | normal text generation, second pass |
| Final score and release | lecturer |

Why not Decisions API alone: it gives no evidence, so it cannot satisfy the transparency requirement. Why not generation alone: the model does arithmetic and every score needs a long output. The engine keeps results reproducible and swappable across providers.

## Data model

- `assignments.gradingContext` (jsonb, versioned): `{ sources[], cells[], rules[], thresholds }`.
  - `sources`: outcome (CPMK/Sub-CPMK code), course file with optional chapter/tag range, standard (CEFR level + skill from a built-in library), lecturer note (model answer, sample responses, common errors).
  - `cells`: criterionId x sourceId with a role: `judge_against`, `check_content`, `align_to`, `unused`.
  - `rules`: typed kinds only, no free-text expressions. `cap` (max level if a fact is true), `penalty` (late, per day), `require` (missing element), `route` (force review when a fact is true).
  - `thresholds`: confidence below X means needs review; per course default, per assignment override.
- Reusable context packs at course level (for example "B1 writing") referenced by assignments.
- Hash of the whole context stored on every AI draft; editing the matrix marks drafts stale (extends `computeRubricHash`).
- Per-criterion AI result stored on the draft: level probabilities, chosen level, confidence, evidence (second pass), decision trace (rules applied, why).

## Phases

0. **Spike (go/no-go).** Take about 50 already-graded, anonymized submissions across two courses. Compare Decisions `score` per criterion against the lecturer's final level and against current generation-based grading. Measure agreement, calibration of confidence, cost, latency, and Indonesian/German performance. Paid-tier key only. Decides whether Decisions is the classifier or only an option.
1. **Fix the prompt now (any provider).** Send level descriptors and CPMK, return per-criterion level and evidence. Benefits everyone and is the baseline for phase 0.
2. **Matrix model and editor.** Data, version hash, editor, "what the AI will see" preview with size estimate, student-facing "judged against" summary, AI-suggested matrix from the RPS that the lecturer must approve.
3. **Decision engine.** Pure module in `src/shared` with golden tests: inputs are facts plus per-criterion level probabilities, output is points, flags, route and a trace. Typed rules form UI. Deterministic by construction, same inputs give same output.
4. **Classifier interface in the AI engine.** `classify(questions, input)` as a provider capability. Native for Gemini Decisions; emulated by structured JSON generation on other providers (marked "less calibrated"). Requires the AI engine plan, phases 2 to 3.
5. **Two-pass workflow.** Pass 1 classifies every submission with limited concurrency (no Batch API support), engine routes: confident goes to "AI suggested", low confidence goes to "needs review". Pass 2 generates evidence quotes and feedback on demand or for flagged items. Fits the phone quick-grade sheet.
6. **Calibration and monitoring.** Log lecturer final level against AI level per criterion, tune thresholds per course, drift report, per-language and per-level fairness check, admin view.

## Risks

- Decisions API is `v1beta` and Gemini-only: wrap it behind the classifier interface so the engine survives a provider change.
- No explanations: transparency depends on pass 2, so the cheap pass alone is never shown to students as justification.
- Independent questions: per-criterion consistency is enforced by the engine (for example one criterion cannot exceed a gating criterion).
- Per-criterion different sources: the Decisions `input` is shared, so either one request per criterion, or put criterion-specific source references in the instructions. Measure cost in the spike.
- Confidence may be miscalibrated for essay grading: thresholds are tuned on data, never assumed.
- Privacy and consent: student work goes to Google; anonymous refs only; update the privacy notice.
- Over-building the rules: start with cap, penalty, require, route. Add kinds only when a real course needs one.

## Acceptance

- A lecturer can wire criteria to sources, see exactly what the AI receives, and approve it before grading runs.
- Same classifier output plus same matrix always produces the same score and route; every score has a readable trace.
- Changing the matrix, rubric or thresholds marks old drafts stale.
- Switching AI provider keeps the engine and results format intact.
- Spike report with agreement and cost numbers exists before phases 4 to 6 start.
