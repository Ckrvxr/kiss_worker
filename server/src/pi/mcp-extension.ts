import {
  createMcpAdapter,
  registerMcpServer,
  MCP_STATUS_EVENT,
  MCP_TOOL_APPROVAL_REQUEST_EVENT,
} from "pi-mcp-adapter";

import {
  KISS_MCP_APPROVAL_EVENT,
  KISS_MCP_STATUS_EVENT,
} from "../application/mcp-runtime-state.js";

type PiExtension = {
  on(event: string, handler: (...args: unknown[]) => void): void;
  events: {
    emit(channel: string, data: unknown): void;
    on(channel: string, handler: (data: unknown) => void): () => void;
  };
};

/**
 * The adapter is intentionally loaded by Pi's Jiti extension loader. The
 * published adapter entrypoint is TypeScript, so importing it from the
 * compiled Node server would make Node attempt to strip types in node_modules.
 */
export default function kissWorkerMcpExtension(pi: PiExtension): void {
  createMcpAdapter()(pi as never);
  const internalUrl = process.env.KISS_WORKER_INTERNAL_MCP_URL;
  const internalToken = process.env.KISS_WORKER_INTERNAL_MCP_TOKEN;
  const internalRegistration =
    internalUrl && internalToken
      ? registerMcpServer({
          pi: pi as never,
          name: "kiss_worker_internal",
          definition: {
            url: internalUrl,
            headers: { Authorization: `Bearer ${internalToken}` },
            lifecycle: "keep-alive",
          },
        })
      : undefined;
  const unsubscribeStatus = pi.events.on(MCP_STATUS_EVENT, (snapshot) => {
    pi.events.emit(KISS_MCP_STATUS_EVENT, snapshot);
  });
  const unsubscribeApproval = pi.events.on(
    MCP_TOOL_APPROVAL_REQUEST_EVENT,
    (request) => {
      pi.events.emit(KISS_MCP_APPROVAL_EVENT, request);
    },
  );
  // The Pi runtime invalidates tracked subscriptions on reload. This explicit
  // cleanup also keeps old bridge instances harmless if an older Pi runtime
  // does not track event-bus subscriptions for extension factories.
  pi.on("session_shutdown", () => {
    void internalRegistration?.dispose();
    unsubscribeStatus();
    unsubscribeApproval();
  });
}
