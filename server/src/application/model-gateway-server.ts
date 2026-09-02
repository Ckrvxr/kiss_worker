/**
 * @deprecated Import the gateway transport from `transport/openai-gateway-server`.
 * This re-export keeps the internal application wiring stable while the
 * OpenAI-compatible protocol remains isolated from the official API transport.
 */
export {
  ModelGatewayServer,
  type ModelGatewayServerOptions,
} from "../transport/openai-gateway-server.js";
