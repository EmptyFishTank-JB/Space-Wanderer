# Review template (for AI reviewers)

Reviewers other than Claude (Codex, Grok, Gemini, ...) read the code and write **one Markdown file** in `claude_review/`. They do not
edit any other file. Claude reads every review, decides what to take, implements it, and records each decision in
[`docs/DECISIONS.md`](../docs/DECISIONS.md). A review is final once written: Claude answers in its own file and never edits a
reviewer's.

**File name:** `Space-Wanderer_<Reviewer>_<Topic>_<YYYY-MM-DD>.md`, for example `Space-Wanderer_Codex_Render_Perf_2026-12-21.md`.

Copy everything below the line into the new file and fill it in.

---

# <Topic>: <Reviewer> review, <YYYY-MM-DD>

- **Reviewer:** <name and model>
- **Date:** <YYYY-MM-DD>
- **Commit inspected:** <full SHA of `main`>, from `git rev-parse HEAD`
- **Scope:** <the files, systems or question looked at; what was left out>
- **How it was checked:** <reading only / ran the tests (`node --test tests/*.test.mjs`) / ran a tool (`node tools/gpu-parity.mjs`, the benchmark page) / measured>

## Summary

<Three to five sentences: the most important findings, in order.>

## Findings

Rank each finding. **P0**: a crash, a wrong result, lost saves, or a serious frame-time problem. **P1**: a real bug or a clear
improvement worth doing soon. **P2**: nice to have.

### P0-1. <Short title>

- **Where:** `path/to/file.js:123` (and any other places)
- **What:** <the problem, in plain words>
- **Why it matters:** <the effect on players, frame time, memory or correctness, with numbers where you have them>
- **Proposed fix:** <the idea, plus pseudocode or a short diff sketch; no full rewrites>
- **Trade-offs:** <what it could cost: visual fidelity, memory, CPU, complexity>
- **Risk check:** say whether it could affect any of these, and how:
  - the retro look (the 320 x 180 picture, the palette and dither);
  - the card-first rule (one GPU frame per picture, zero readbacks);
  - determinism (seeded worlds, saved games);
  - controller-first input;
  - the processor fallback.
- **How to verify:** <one or two sentences: which test, tool or measurement shows the fix worked>
- **Confidence:** <high / medium / low>

### P1-1. <Short title>

<Same fields.>

### P2-1. <Short title>

<Same fields.>

## Things checked and found fine

<Optional: what was looked at and needs no change, so the next reviewer does not repeat it.>

## Open questions for Claude or the owner

<Optional.>
