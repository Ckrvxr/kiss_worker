import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const serverRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = resolve(serverRoot, "src/pi/mcp-extension.ts");
const destination = resolve(serverRoot, "dist/pi/mcp-extension.ts");

mkdirSync(dirname(destination), { recursive: true });
copyFileSync(source, destination);
