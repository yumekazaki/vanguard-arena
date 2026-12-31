# Official-import guardian and discard skill batch

Parent: 1c9f515c6a372f84f48eb5c0d068b77c5bd37b60, collaboration branch. Prior PR #93 merged after 3,220/3,220 regression tests passed. It added 104 compiled blocks (4,869 / 21,019 at its verified runtime audit).

This batch registers 44 additional exact imported blocks: 26 conditional-discard guardian protection, nine optional self-discard to Soul, nine GC opponent-grade continuous shield. Reuses the existing trusted handlers, with exact stable IDs, text blocks and source references in the engine. No generic free-text execution, sibling completion, or new legacy registry claim.

Local connector-extracted fixture: node --test ability-official-import-guardian-batch.test.js — 4 passed, 0 failed. Every AUTO is checked for both seats, private prompt projection, cross-seat rejection without mutation, defender-only discard and threshold or self-discard/decline/turn/instance behavior. Continuous shield tested against exact circle and minimum opponent grade. GitHub CI runs against the full runtime catalog and curated definition registry; full integration gate still required.

Source reviewed against repository official import, not independent current official rulings. No live multiplayer browser verification or deployment. Main and collaboration remain divergent (including main-only gameplay UX modules and modified shared engine/reducer/app); preserve both and reconcile with coordinator before publishing. Do not regenerate existing legacy assignments or manually promote verified counts before P0 reconciliation.
