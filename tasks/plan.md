# Implementation Plan: Model Access Cleanup

## Overview

Remove the redundant application-level model catalog sync flow from model access management. Pi owns model catalog updates; the application keeps provider/model management, enablement, and ordering.

## Architecture Decisions

- Keep the existing Pi-backed `model.catalog.refresh` path for normal catalog loading.
- Remove the app-level sync command, confirmation flow, lock state, and transient new-model marker.
- Preserve model editing, enable/disable controls, and independent manual/automatic ordering.

## Task List

### Phase 1: Remove obsolete contract and persistence behavior

- [x] Task 1: Remove the sync command and lock fields from protocol and bridge contracts.
  - Acceptance: the removed catalog-sync command and model lock field are absent from the public contract.
  - Verify: protocol and server tests pass.
  - Files: `packages/protocol/src/index.ts`, `web/src/bridge/agent-contract.ts`, `web/src/client/network-client.ts`.

- [x] Task 2: Remove sync-only reconciliation branches from the controller.
  - Acceptance: normal Pi refresh remains available without destructive sync or lock-specific behavior.
  - Verify: controller tests cover catalog refresh and persisted ordering.
  - Files: `server/src/pi/model-controller.ts`, `server/tests/model-controller.test.ts`.

### Checkpoint: Backend contract

- [x] Protocol, server, and focused controller tests pass.
- [x] Server build succeeds.

### Phase 2: Remove obsolete UI flow

- [x] Task 3: Remove the sync action and runtime “new” markers from the model access panel.
  - Acceptance: provider cards retain search, ordering, editing, and enablement without a model-list sync button.
  - Verify: component tests cover the remaining model access flow.
  - Files: `web/src/ui/features/settings/ModelAccessPanel.tsx`, `web/src/ui/features/settings/ProviderCard.tsx`, `web/src/i18n/locales/zh-CN.json`, `web/src/i18n/locales/en-US.json`.

- [x] Task 4: Remove the sync-only lock control from the model configuration dialog.
  - Acceptance: model configuration keeps editable runtime parameters without a lock option.
  - Verify: component tests cover the remaining save payload.
  - Files: `web/src/ui/features/settings/ModelConfigDialog.tsx`, `web/src/ui/features/settings/ModelAccessPanel.tsx`.

### Checkpoint: UI integration

- [x] Web component tests, lint, and format checks pass.
- [x] Browser flow confirms the sync button and lock option are absent while model management remains available.

### Phase 3: Final verification

- [x] Task 5: Run full tests, build, and browser regression checks.
  - Acceptance: all repository tests pass; no console errors; no horizontal overflow at supported widths.
  - Verify: `npm test`, `npm run build`, web lint/format checks, and local browser verification.
  - Files: no source changes expected.

## Risks and Mitigations

| Risk                                           | Impact | Mitigation                                                                           |
| ---------------------------------------------- | ------ | ------------------------------------------------------------------------------------ |
| Pi refresh changes the available model catalog | Medium | Keep model management state and ordering separate from Pi's runtime catalog refresh. |
| Existing refresh callers rely on old behavior  | Medium | Keep the existing non-destructive `model.catalog.refresh` command unchanged.         |

## Open Questions

- None; requirements are confirmed in `SPEC-settings-ui.md`.
