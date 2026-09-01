export type ApplicationLogLevel = "info" | "debug";

export function resolveApplicationLogLevel(
  settings: Readonly<Record<string, string | boolean>>,
): ApplicationLogLevel {
  if (settings["debug-mode"] === true) return "debug";
  return settings["log-level"] === "verbose" || settings["log-level"] === "详细"
    ? "debug"
    : "info";
}
