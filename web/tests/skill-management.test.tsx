import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";

import type { SkillCatalog } from "@kiss-worker/protocol";
import type { AgentBridge } from "../src/bridge/agent-contract";
import { I18nProvider } from "../src/i18n/i18n";
import { SkillManagementPanel } from "../src/ui/features/settings/SkillManagementPanel";

const initialCatalog: SkillCatalog = {
  groups: [
    {
      scope: "user",
      rootPath: "/Users/test/.agents/skills",
      skills: [
        {
          id: "skill:user:interview-me",
          scope: "user",
          name: "interview-me",
          description: "Clarifies intent.",
          filePath: "/Users/test/.agents/skills/interview-me/SKILL.md",
          enabled: true,
        },
      ],
    },
    {
      scope: "application",
      rootPath: "/Users/test/.pi/agent/skills",
      skills: [
        {
          id: "skill:application:frontend-ui",
          scope: "application",
          name: "frontend-ui",
          description: "Builds interfaces.",
          filePath: "/Users/test/.pi/agent/skills/frontend-ui/SKILL.md",
          enabled: false,
        },
      ],
    },
  ],
};

function renderPanel() {
  let catalog = initialCatalog;
  const listeners = new Set<(nextCatalog: SkillCatalog) => void>();
  const bridge = {
    getSkillCatalog: vi.fn(async () => catalog),
    setSkillEnabled: vi.fn(async ({ skillId, enabled }) => {
      catalog = {
        groups: catalog.groups.map((group) => ({
          ...group,
          skills: group.skills.map((skill) =>
            skill.id === skillId ? { ...skill, enabled } : skill,
          ),
        })),
      };
      for (const listener of listeners) listener(catalog);
      return catalog;
    }),
    subscribeSkillCatalog(listener: (nextCatalog: SkillCatalog) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    openUserSkillsDirectory: vi.fn(async () => undefined),
    openApplicationSkillsDirectory: vi.fn(async () => undefined),
  } as unknown as AgentBridge;

  render(() => (
    <I18nProvider initialPreference="zh-CN">
      <SkillManagementPanel agentBridge={bridge} />
    </I18nProvider>
  ));
  return bridge;
}

describe("SkillManagementPanel", () => {
  it("shows user and application skills with two root directory actions", async () => {
    const bridge = renderPanel();

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "用户技能" })).toBeTruthy(),
    );
    expect(screen.getByRole("heading", { name: "应用技能" })).toBeTruthy();
    expect(screen.getByText("Clarifies intent.")).toBeTruthy();
    expect(screen.getByText("Builds interfaces.")).toBeTruthy();
    expect(
      screen.getAllByRole("button", { name: /打开.*技能目录/ }),
    ).toHaveLength(2);
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(
      screen.getByRole("checkbox", { name: "启用 interview-me" }),
    ).toHaveProperty("checked", true);
    expect(
      screen.getByRole("checkbox", { name: "启用 frontend-ui" }),
    ).toHaveProperty("checked", false);
    expect(screen.queryByText(/当前加载状态/)).toBeNull();

    await fireEvent.click(
      screen.getByRole("checkbox", { name: "启用 frontend-ui" }),
    );
    await waitFor(() =>
      expect(bridge.setSkillEnabled).toHaveBeenCalledWith({
        skillId: "skill:application:frontend-ui",
        enabled: true,
      }),
    );
  });
});
