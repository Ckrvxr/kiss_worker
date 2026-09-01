# Session Prompt Queue Tasks

## Phase 1: Contract and persistence

- [x] Task 1: Add queue protocol types, commands, snapshot and event schemas
  - Acceptance: shared schema accepts queue/interrupt and all queue statuses; enqueue/delete commands and queue update event validate strictly.
  - Verify: protocol build and focused protocol tests pass.
  - Files: `packages/protocol/src/index.ts`, protocol tests.
  - Dependencies: None.
  - Estimated scope: Medium.

- [x] Task 2: Add SQLite queue table and atomic store operations
  - Acceptance: enqueue/claim/status/delete/recover operations are durable and conditional; session deletion removes queue rows.
  - Verify: in-memory SQLite tests cover ordering, duplicate turnId, deletion rules, terminal transitions and reopen recovery.
  - Files: `server/src/application/storage-ports.ts`, `server/src/storage/database.ts`, `server/tests/database.test.ts`, `server/tests/session-queue-store.test.ts`.
  - Dependencies: Task 1.
  - Estimated scope: Large.

## Checkpoint: Foundation

- [x] Protocol and database focused tests pass.
- [x] `npm run build` succeeds.
- [x] No API key, token or real prompt data is present in the diff.

## Phase 2: Server orchestration

- [x] Task 3: Add non-blocking enqueue and FIFO drain worker
  - Acceptance: idle prompts dispatch directly without persistence; running queue submissions return after persistence; one session drains FIFO; stop/error leaves later items queued; full queue snapshots broadcast.
  - Verify: service tests use a deterministic fake registry and assert final states/execution order.
  - Files: `server/src/application/session-queue-service.ts`, `server/src/application/session-service.ts`, `server/src/application/session-ports.ts`, server queue tests.
  - Dependencies: Task 2.
  - Estimated scope: Large.

- [x] Task 4: Add interrupt priority, abort integration, deletion and startup recovery
  - Acceptance: interrupt preserves partial/current and original pending queue without persisting the new prompt; manual stop/error leaves queued items untouched; only queued items delete; startup marks running unknown and keeps queued items without auto-running.
  - Verify: command/startup tests cover abort races, recovery and command quick acknowledgement.
  - Files: `server/src/application/session-queue-service.ts`, `server/src/application/session-command-handler.ts`, `server/src/main.ts`, server service/command tests.
  - Dependencies: Task 3.
  - Estimated scope: Large.

## Checkpoint: Server behavior

- [x] Idle direct dispatch, FIFO, stop/error retention, interrupt direct dispatch and deletion tests pass.
- [x] Existing session/registry/command tests pass.
- [x] `npm run lint --workspace @kiss-worker/server` succeeds.

## Phase 3: Client contract and UI

- [x] Task 5: Map queue snapshots/events in the network client
  - Acceptance: openSession returns queue; queue events reach session-scoped listeners; missing queue normalizes to empty.
  - Verify: network client tests cover event mapping, filtering and reconnect snapshot.
  - Files: `web/src/client/agent-contract.ts`, `web/src/client/network-client.ts`, `web/tests/network-agent-client.test.ts`.
  - Dependencies: Task 4.
  - Estimated scope: Medium.

- [x] Task 6: Allow running-time input and add queue/interrupt mode control
  - Acceptance: textarea stays enabled while running; queue is default only while the controls are visible; idle mode controls are hidden and prompts dispatch directly; empty running composer still stops; non-empty submits selected mode.
  - Verify: TaskComposer and ConversationView tests cover accessible names and both send paths.
  - Files: `web/src/ui/components/use-task-composer.ts`, `web/src/ui/components/TaskComposer.tsx`, `web/src/ui/features/conversation/ConversationView.tsx`, web tests.
  - Dependencies: Task 5.
  - Estimated scope: Large.

- [x] Task 7: Render authoritative queue items and delete pending items
  - Acceptance: only pending queued items render and have delete; running/terminal items stay out of the active card; UI never locally mutates server queue; responsive styles and translations exist.
  - Verify: component tests and manual browser check at 320/768/1024/1440px.
  - Files: conversation queue component/state, `global.css`, locale files, web tests.
  - Dependencies: Task 6.
  - Estimated scope: Large.

## Phase 4: Integration verification

- [x] Task 8: Add regression/E2E coverage and run full quality gates
  - Acceptance: critical flow works with fake runtime; no console errors; build/lint/format/full tests pass.
  - Verify: `npm run test:e2e --workspace @kiss-worker/web`, `task test`, `npm run format:check`.
  - Files: e2e script and only tests needed for regressions.
  - Dependencies: Task 7.
  - Estimated scope: Medium.

## Final Checkpoint

- [x] All spec success criteria pass.
- [x] Worktree diff reviewed and contains no secrets.
- [ ] User reviews changes before any commit/push.

## Follow-up: Conversation Experience Hardening

- [x] Task 9: Preserve session identity and runtime configuration across rapid conversation switches.
  - Acceptance: stale async work is ignored; persisted sessions open without being overwritten by global defaults; reopened controls reflect the session snapshot.
  - Verify: focused App/ConversationView/NetworkAgentClient race tests.
- [x] Task 10: Make model and thinking controls optimistic and race-safe.
  - Acceptance: slider updates immediately; only the latest failed request can roll back; controls remain keyboard accessible.
  - Verify: focused ModelPicker and ConversationView tests.
- [x] Task 11: Frame-batch streaming scroll and harden queue interactions.
  - Acceptance: one scroll write per animation frame; user scroll intent is respected; queue deletion is single-flight with visible state and errors.
  - Verify: focused conversation live tests.
- [x] Task 12: Expand and run real-browser conversation E2E plus all quality gates.
  - Acceptance: switching, slider, streaming follow/manual scroll, queue/interrupt/delete all pass without console errors at desktop and narrow widths.
  - Verify: web E2E, task test, format check, diff review.
