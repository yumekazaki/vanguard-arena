# Vanguard Arena — persistent instructions for AI developers

## Mission and precedence
Complete rules-accurate card ability automation across the entire supported catalog, with minimal player interaction, without rebuilding the simulator or sacrificing existing desktop, mobile, console, practice or online functionality. Read this file at every session start. Follow the user's explicit requirements, official rules/card errata and the existing contribution contract. This file supersedes historical branch/status instructions only where they conflict with the current verified remote state; it does not override rules.

## Resume without repeating work
1. Check the actual Git status, remote refs and current branch. Read [the audit](docs/AUTOMATION_AUDIT.md), [engine spec](docs/ABILITY_ENGINE_SPEC.md), [mechanics map](docs/MECHANIC_REGISTRY.md), [workflow](docs/AUTOMATION_WORKFLOW.md), [testing standard](docs/TESTING_STANDARD.md) and `ABILITY_CONTRIBUTION_GUIDE.md`. Do not reread the entire long historical status log each batch.
2. Confirm the primary coordinator's published integration baseline; compare it with current main and any local uncommitted work. Do not overwrite either branch, deploy or use stale handoff prose as authority. The two remote branches were divergent at audit time.
3. Read only relevant records from `ability-work-registry.jsonl`, `ability-work-batches.json`, `ability-work-assignments.json`, `ability-work-completed-assignments.json` (when present), `card-verification-manifest.json` and `catalog-progress.json`. These are the canonical existing ledgers; do not create parallel ability registries or hand-edit generated progress totals.
4. Follow the P0 gates in `docs/AUTOMATION_PRIORITIES.json` before expanding worker assignments. For a claimed batch resume unfinished IDs instead of reimplementing verified work. Check current remote claims AND expanded card scope, reservations and contribution files. New claims require a reconciled published baseline.
5. Implement a coherent batch, run focused tests, checkpoint code and precise evidence, then continue to the next independent task. Keep unresolved ambiguities explicit. Do not stop after planning unless genuinely blocked or execution ends.

## Engineering constraints
- Reuse `ability-engine.js`, `ability-definitions.js`, `ability-server-reducer.js`, existing app prompts and Supabase authority path. Prefer parameterized exact reviewed families, not regex-only guessing or one-off copies.
- Bind exact game instance/event, owner/controller, timing, zone, conditions, choices and costs; distinguish AUTO, ACT, CONT, Orders, triggers and rule actions. No unsupported effect may silently succeed.
- Only ask players for meaningful legal choices and cost decisions. Keep all pending abilities, honor official check timing, legal player/order and mandatory behavior; never implement a generic stack.
- The server/trusted reducer validates choices and transactions; never send private card identities to an opponent/spectator or trust client-supplied actor. No secret keys in browser code. Preserve safe relay compatibility until tested cutover; do not claim host relay is server authority.
- No unrelated UI, assets, dependencies, catalog replacements or refactors. Every choice must work with touch/click/controller-friendly navigation; no hover/keyboard-only action.
- Workers own disjoint whole-card scopes; unique contribution/tests only unless explicitly coordinated. Core engine, reducer, app, shared schema and ledgers are coordinator-owned. Integrate serially, never force-push, never release claims until integration/abandonment is confirmed.
- Run focused checks per slice and full suite at integration gates, not every tiny edit. Record exact commands, failures/skips and source digest. A compiled block, shared pattern or passing generic test is not a fully verified card.

## Completion
All supported printed abilities and non-icon mechanics accounted for in a reconciled runtime catalog, legal event/timing/cost/selection/resolution supported; exact official text/rulings verified; fresh evidence for all sibling abilities; privacy and both seats validated; actual browser play across supported devices; no silently manual fallback. Report separately catalog coverage, compiled, unsupported, ability evidence, whole-card verified and live-play readiness. Never promise a speed multiplier or 100% prematurely.
