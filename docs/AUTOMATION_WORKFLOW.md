# Fast, resumable work protocol

## 0. Reconcile before creating claims
Coordinator checks current main, collaboration branch and actual primary local changes; capture exact refs. Build an isolated integration branch retaining newer website/mobile/private-selection changes and newer reviewed automation. Never overwrite the active checkout. Reconcile browser catalog sources with audit loader and add a regression proving parity; do not regenerate old queue until the complete scope and stable IDs are known. Run clean tests and validate current evidence digest. Inspect remote claims, open PRs and contribution reservations against the expanded whole-card scope, including old baseline IDs. Freeze new claims during queue rebuild. Existing owners retain their card scopes until coordinator explicitly resolves them; do not abandon or reuse a claim solely because a generated batch changed. Publish a coherent baseline, regenerated ledgers and exact next task; then allow claims.

## 1. Source of truth and worker routine
Existing canonical files:
- ability-work-registry.jsonl: per-ability current work rows and stable IDs.
- ability-work-batches.json: generated whole-card batch membership, dependencies and status.
- ability-work-assignments.json: coordinator reservations; ability-work-completed-assignments.json when present.
- ability-work-registry-manifest.json: baseline and queue summaries.
- card-verification-manifest.json: exact evidence, suite digest and strict card verification.
- catalog-progress.json: generated scoped counts; do not hand edit.
- docs/AUTOMATION_PRIORITIES.json: system dependency sequence, NOT a parallel per-ability queue.

Use current remote integration tip and existing claim script, not a historical Windows path:
```sh
node scripts/claim-ability-batch.js --batch <AVAILABLE-BATCH-ID> --worker <unique-worker-id>
```
Non-forced remote claim ref is the lock. Verify current batch ID, card scope, baseline, existing claims and contribution reservations first; if collision, stale baseline or overlapping scope, stop that claim. Preassigned owners do not re-claim. Isolated worktree and unique file per batch. Reuse reviewed families: exact text first, then parameterized variants after checking each card's full semantics. Submit batch contribution under ability-contributions/batch-<ID>.js plus focused tests; dependency request if core change needed. Complete siblings when feasible. Worker PR goes to confirmed integration branch, not publishing main. Coordinator validates scope, reviews and integrates serially; use existing integrate script only after reviewing its coverage and current membership.

## 2. Speed and quality
Rank by number of genuinely compatible unsupported abilities unlocked / estimated review effort; additionally promote near-complete whole cards. Use existing category, keyword and exact text grouping as triage. Run independent focused tests in parallel if resources permit; benchmark concurrency, cap memory and avoid running the same catalog scan from every worker. Cache/index confirmed current inputs; never reuse stale digest or suppress tests. Full suite per integration checkpoint or core change set; focused tests for each contribution. The committed latest collaboration suite took ~9.7 minutes, while catalog parsing was reported ~6.6 seconds: semantic review and integration reliability are the priority, not more parser workers. Do not spend hours rewriting docs, rescanning verified IDs or polishing unrelated UI.

## 3. Coordinator commands (from reconciled checkout)
Use actual command help/source when branch differs. Existing scripts on audited collaboration support:
```sh
node scripts/audit-ability-catalog.js
node scripts/build-ability-category-inventory.js --output .card-pipeline/ability-category-inventory.json
node scripts/unsupported-ability-patterns.js
node --test <focused-test-file>
node scripts/integrate-ability-contribution.js <BATCH-ID>
node scripts/record-ability-test-evidence.js --ability <ABILITY-ID> --test <TEST-FILE>
node --test --test-concurrency=4 --test-reporter=tap
node scripts/promote-fully-verified-cards.js
node scripts/update-card-progress.js
node scripts/build-ability-work-queue.js --output .card-pipeline/ability-work-queue.json
node scripts/build-ability-work-registry.js --baseline <EXACT-COMMITTED-BASELINE> --queue .card-pipeline/ability-work-queue.json
```
Use record script only on genuine reviewed tests, preserve passing/full TAP output and record actual suite summary/digest through existing manifest convention after run. Promotion command without --apply is dry run; only coordinator applies after evidence review. Queue rebuild is coordinator-only after freeze and claim reconciliation. A generated manifest's baseline must reference a real committed source snapshot and match the published worker handoff. Prefer targeted diff checks over repeatedly reading megabyte ledgers.

## 4. Durable handoff after every meaningful batch
Commit coherent changes and append/update a short current checkpoint (in existing MULTI_WORKER_HANDOFF.md or coordinator handoff). Include exact commit, branch, owner/batch, finished/still missing exact ability IDs, changed mechanics and files, official source/rules links, focused tests and outcome, full suite/digest freshness, generated counts with denominator, unresolved blockers, next exact batch or dependency. No guessed progress or duplicate assignment. Stop only at an explicit blocker, execution boundary or completed goal; leave enough evidence to resume without conversation history. Ask user only for essential decisions or access.

## Next action
Start P0-BASELINE and P0-CATALOG in AUTOMATION_PRIORITIES.json; these are blockers to an honest global completion report. They are not permissions to discard work or modify production.
