import type { InteractiveShell, SandboxError, SandboxService } from "@repo/sandbox";
import { Effect, type Scope } from "effect";
import { voiceSocket } from "../http/socket.js";
import type { RelaySocket } from "../terminal/relay.js";

export function connectPty(
  sandbox: SandboxService,
  shell: InteractiveShell,
): Effect.Effect<RelaySocket, SandboxError, Scope.Scope> {
  return Effect.flatMap(sandbox.connectPty(shell), (socket) => voiceSocket(socket));
}
