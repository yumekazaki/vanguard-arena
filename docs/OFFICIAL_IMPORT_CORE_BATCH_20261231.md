# Official-import core ability batch — 2026-12-31

Parent: 399ffb91a83470378a8c608a5e0a21b18e985412 (PR #92). This is a coordinator integration candidate, not a legacy worker assignment or a claim against existing registry IDs.

- 60 exact grade-0 second-player ride draws (59 sole printed AUTO blocks; one card has a separate unsupported CONT).
- 34 exact Sentinel keyword blocks (the separate perfect-guard abilities are not included).
- 10 exact own-turn rear-guard +2000 continuous-power blocks.
- 104 exact ability IDs, using existing effect handlers and registration API. The source references and complete exact block text are embedded with the registry registration in ability-engine.js.
- The two ride-draw records with additional Happy Toys text are excluded. No other abilities, catalog contents, visuals or input scheme are changed.

Source: repository official catalogue import. Exact text comparison is not independent verification of each official link or ruling.

Focused test: `node --test ability-official-import-core-batch.test.js` checks all records against the runtime catalog, source/index integrity, altered-text rejection, passive conditions and both multiplayer seats. On the local connector-extracted fixture, all 3 tests passed, including foreign-seat prompt projection, foreign-seat rejection, same-instance ride validation, second-player condition and replay prevention. CI must repeat against the actual full catalog and curated definitions, then complete the integration regression suite.

Do not promote whole-card verification or modify generated legacy coverage totals until reconciliation and evidence gates pass. No live browser or console/phone smoke testing has been performed for this batch. Continue with exact optional AUTO families and legal choice workflows after integration gates.
