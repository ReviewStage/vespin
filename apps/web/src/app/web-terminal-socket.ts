import { openTerminalSocketOver } from "@repo/host/effect";

export const openTerminalSocketFromPage = openTerminalSocketOver((url) => new WebSocket(url));
