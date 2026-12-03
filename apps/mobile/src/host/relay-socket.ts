import { openTerminalSocketOver } from "@repo/host/effect";

type ReactNativeWebSocket = new (
  url: string,
  protocols: string | readonly string[] | null,
  options: { readonly headers: Readonly<Record<string, string>> },
) => WebSocket;

export const openRelaySocket = openTerminalSocketOver((url, headers) => {
  // SAFETY: the global is React Native's own `WebSocket`, which takes the headers option the DOM's declaration does not name.
  const Socket = WebSocket as ReactNativeWebSocket;

  return new Socket(url, null, { headers });
});
