# Review template (for AI reviewers)

Reviewers other than Claude (Codex, Grok, Gemini, ...) read the code and write **one Markdown file** in `claude_review/`. They do not
edit any other file. Claude reads every review, decides what to take, implements it, and records each decision in
[`docs/DECISIONS.md`](../docs/DECISIONS.md). A review is final once written: Claude answers in its own file and never edits a
reviewer's.

## Working rules for reviewers (owner, 2026-12-22)

1. **Markdown only, on your own branch.**
   - Write only `.md` files in `claude_review/`, and push to your own branch (for example `codex/...` or `grok/specs-...`), never `main`.
   - Never edit code, tests, data or other docs. Claude implements everything.
   - If you started editing code by mistake, discard it before pushing.
2. **Stay one or two items ahead.** Write specs only for the items next in the "Now" list of `docs/TODO.md`, or for items you're asked to cover. Specs written far ahead go stale as the code moves.
3. **Decide the small things yourself.** Pick sensible defaults and say what you picked. Keep the "Review questions for Claude" to the few that are truly a design call or an owner decision, about five at most.
4. **One owner per topic.**
   - Grok: terrain, oceans, weather, lighting and visuals.
   - Codex: architecture, performance, tests, the play loop, and reviewing Claude's merged code for bugs after big merges.
   
   Don't write about another reviewer's topic unless asked.
5. **Keep it short.** A spec is a page or two. Add detail only where it's risky (data formats, parity, saves, the one-GPU-frame rule). Cite `file:line` at the commit you inspected.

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
