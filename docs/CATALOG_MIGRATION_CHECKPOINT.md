# Runtime catalog migration — first implementation slice

The read-only audit now defaults to the browser's actual collectible catalog, in index.html script order: original, official supplement and user cards (same shared window and ID semantics). It reports distinct source counts, digest and IDs with missing text. Duplicate IDs, absent scripts/files and destructive supplement changes fail loudly. Synthetic runtime token mechanics and non-icon Orders/triggers still require separate review.

Run:
```sh
node --test scripts/runtime-catalog.test.js
node scripts/audit-ability-catalog.js
node scripts/audit-ability-catalog.js --base-only
```

**Deliberate migration boundary:** existing importable loadCatalog() and generated progress/assignment/promotion workflows still use the original snapshot for compatibility with existing IDs, reserved scopes, contributions and tests. New progress reports explicitly label base-only scope. Do not reset reservations, overwrite the registry or infer full completion from those reports. Next: obtain the primary unpublished checkpoint, reconcile divergent remote source branches and claims, then migrate queue/promotion/metadata generation to loadRuntimeCatalog().cards, retain verified evidence on identical IDs/text, validate all sibling abilities and non-icon mechanics, and publish fresh evidence. Never auto-promote new records just because they parse.

This slice does not modify gameplay or deploy the website.

## Call-over check window fix
Browser call-over now collects the displaced unit's retirement and replacement unit placement together under one check-window ID, preserving an outer collection if present. It waits until the call finishes before flushing immediate/pending AUTO items. Existing exact instance IDs are retained. The focused browser-function regression tests cover occupied/empty circles and nested collection; this is not full card-specific call-over semantic support, server parity, or live device/multiplayer proof. Effect-generated deferred event replay and catalog family implementation remain follow-up work.

Local verification: 9/9 targeted tests pass (5 runtime-catalog fixtures, 4 call-over browser-function regressions); app.js and modified scripts syntax-check successfully. Full real catalog and repository suite have not been executed locally because the full clone is unavailable. The focused CI workflow is scoped to the collaboration branch and has no deployment action.

## Fresh GitHub Actions audit — 2026-12-31

On implementation commit `5f341414f15d71f07401dd2d56a883c09adf02ca`, GitHub Actions [run 53051969225](https://github.com/yumekazaki/vanguard-arena/actions/runs/53051969225) passed the nine focused tests and the real full-runtime catalog audit: 14,022 base + 2,524 supplement + 5 alternate-art records = **16,551 cards**, 101 blank-text records, **21,019 parsed ability blocks**, 4,765 compiled (**22.67%**), 16,254 unsupported/unreviewed and 0 invalid compiled definitions. The prior 27.62% denominator was incomplete. This is fresh structured coverage, not verified-card or live gameplay coverage. Canonical legacy assignments remain unchanged until the coordinator migrates them. The full-regression job is now included in CI to capture actual full-suite evidence before integration; its result is not yet claimed.
