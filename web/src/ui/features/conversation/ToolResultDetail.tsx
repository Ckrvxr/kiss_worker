import { Index, Show, createMemo } from "solid-js";

type ToolResultField = {
  path: string;
  value: string;
};

function flattenToolResult(
  value: unknown,
  path: string,
  fields: ToolResultField[],
  depth = 0,
): void {
  if (depth >= 12) {
    fields.push({ path, value: JSON.stringify(value, null, 2) });
    return;
  }

  if (Array.isArray(value)) {
    if (value.length === 0) fields.push({ path, value: "[]" });
    value.forEach((entry, index) => {
      flattenToolResult(entry, `${path}[${index}]`, fields, depth + 1);
    });
    return;
  }

  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value);
    if (entries.length === 0) fields.push({ path, value: "{}" });
    for (const [key, entry] of entries) {
      flattenToolResult(
        entry,
        path ? `${path}.${key}` : key,
        fields,
        depth + 1,
      );
    }
    return;
  }

  fields.push({
    path,
    value: typeof value === "string" ? value : JSON.stringify(value),
  });
}

function parseToolResult(output: string): {
  fields: ToolResultField[];
  structured: boolean;
} {
  try {
    const parsed: unknown = JSON.parse(output);
    if (parsed === null || typeof parsed !== "object") {
      return { fields: [{ path: "", value: output }], structured: false };
    }
    const fields: ToolResultField[] = [];
    flattenToolResult(parsed, "", fields);
    return { fields, structured: true };
  } catch {
    return { fields: [{ path: "", value: output }], structured: false };
  }
}

export function ToolResultDetail(props: { output: string }) {
  const result = createMemo(() => parseToolResult(props.output));

  return (
    <div
      class={`conversation-tool-result ${
        result().structured ? "conversation-tool-result--structured" : ""
      }`}
    >
      <Index each={result().fields}>
        {(field) => (
          <div
            class="conversation-tool-result__field"
            data-field={field().path || undefined}
          >
            <Show when={field().path}>
              <span class="conversation-tool-result__key">{field().path}</span>
            </Show>
            <pre class="conversation-tool-result__value">
              <code>{field().value}</code>
            </pre>
          </div>
        )}
      </Index>
    </div>
  );
}
