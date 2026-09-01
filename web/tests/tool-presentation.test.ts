import { describe, expect, it } from "vitest";
import { createI18nStore } from "../src/i18n/i18n";
import { presentTool } from "../src/ui/features/conversation/tool-presentation";

const t = createI18nStore({ systemLocale: "zh-CN" }).t;

describe("presentTool", () => {
  it("describes a bounded, truncated read with its path and line counts", () => {
    const presentation = presentTool(
      {
        name: "read",
        arguments: JSON.stringify({
          path: "web/src/App.tsx",
          offset: 120,
          limit: 80,
        }),
        output: JSON.stringify({
          content: [{ type: "text", text: "first\nsecond" }],
          details: {
            truncation: { truncated: true, outputLines: 80, totalLines: 6432 },
          },
        }),
        status: "completed",
      },
      t,
    );

    expect(presentation).toMatchObject({
      action: "已读取",
      subject: "web/src/App.tsx",
      context: "L120–199",
      result: "显示 80 / 6432 行",
      icon: "file-search",
      tone: "read",
    });
  });

  it("keeps bash and PowerShell commands identifiable on one line", () => {
    expect(
      presentTool(
        {
          name: "bash",
          arguments: JSON.stringify({ command: "npm test\nnpm run build" }),
          output: "",
          status: "running",
        },
        t,
      ),
    ).toMatchObject({
      action: "执行",
      subject: "$ npm test ↵ npm run build",
      icon: "terminal",
      tone: "shell",
      monospace: true,
    });
    expect(
      presentTool(
        {
          name: "powershell",
          arguments: JSON.stringify({ command: "Invoke-Pester" }),
          output: "Command exited with code 1",
          status: "error",
        },
        t,
      ),
    ).toMatchObject({
      action: "执行失败",
      subject: "PS> Invoke-Pester",
      result: "退出码 1",
    });
  });

  it("counts additions and removals from an edit diff", () => {
    expect(
      presentTool(
        {
          name: "edit",
          arguments: JSON.stringify({
            path: "web/src/App.tsx",
            edits: [{ oldText: "old", newText: "new" }],
          }),
          output: JSON.stringify({
            content: [{ type: "text", text: "Successfully replaced 1 block" }],
            details: { diff: " context\n-old\n+new\n+next" },
          }),
          status: "completed",
        },
        t,
      ),
    ).toMatchObject({
      action: "已修改",
      subject: "web/src/App.tsx",
      result: "+2 −1",
      icon: "file-pencil",
      tone: "write",
    });
  });

  it("reports final line count and UTF-8 size for write", () => {
    expect(
      presentTool(
        {
          name: "write",
          arguments: JSON.stringify({
            path: "notes.md",
            content: "你好\nworld",
          }),
          output: "Successfully wrote",
          status: "completed",
        },
        t,
      ),
    ).toMatchObject({
      action: "已写入",
      subject: "notes.md",
      result: "2 行 · 12 B",
      icon: "file-plus",
    });
  });

  it("summarizes grep matches and their files", () => {
    expect(
      presentTool(
        {
          name: "grep",
          arguments: JSON.stringify({ pattern: "TODO", path: "web/src" }),
          output: "a.ts:2: TODO\na.ts:8: TODO\nb.ts:3: TODO",
          status: "completed",
        },
        t,
      ),
    ).toMatchObject({
      action: "已搜索",
      subject: '"TODO"',
      context: "web/src",
      result: "3 处 / 2 个文件",
      icon: "search",
      tone: "search",
    });
  });

  it("marks limited find results as incomplete", () => {
    expect(
      presentTool(
        {
          name: "find",
          arguments: JSON.stringify({ pattern: "**/*.tsx", path: "web/src" }),
          output: JSON.stringify({
            content: [{ type: "text", text: "App.tsx\nHome.tsx" }],
            details: { resultLimitReached: 2 },
          }),
          status: "completed",
        },
        t,
      ),
    ).toMatchObject({
      action: "已查找",
      subject: '"**/*.tsx"',
      context: "web/src",
      result: "至少 2 个路径",
      icon: "folder-search",
    });
  });

  it("treats an empty working-directory listing as a successful result", () => {
    expect(
      presentTool(
        {
          name: "ls",
          arguments: JSON.stringify({ path: "." }),
          output: "(empty directory)",
          status: "completed",
        },
        t,
      ),
    ).toMatchObject({
      action: "已列出",
      subject: "工作目录",
      result: "空目录",
      icon: "folder-open",
    });
  });

  it("falls back to the tool name and first useful argument", () => {
    expect(
      presentTool(
        {
          name: "fetch_weather",
          arguments: JSON.stringify({ city: "Shanghai", days: 3 }),
          output: "sunny",
          status: "completed",
        },
        t,
      ),
    ).toMatchObject({
      action: "已调用",
      subject: "fetch_weather · city=Shanghai",
      icon: "tool",
      tone: "generic",
    });
  });
});
