import {
  getSessionMessages,
  type Options,
  type Query,
  type SDKMessage,
  type SDKUserMessage,
  type SessionStore,
  startup,
} from "@anthropic-ai/claude-agent-sdk";
import { Context, Layer } from "effect";

export type ClaudeCodeSession = AsyncIterable<SDKMessage> &
  Pick<Query, "interrupt" | "setModel" | "applyFlagSettings" | "close">;

export interface StartedClaudeCode {
  readonly query: (prompt: AsyncIterable<SDKUserMessage>) => ClaudeCodeSession;
}

export interface ClaudeCodeService {
  readonly startup: (options: Options) => Promise<StartedClaudeCode>;
  readonly sessionChain: (
    sessionId: string,
    cwd: string,
    store: SessionStore | undefined,
  ) => Promise<readonly string[]>;
}

export class ClaudeCode extends Context.Service<ClaudeCode, ClaudeCodeService>()(
  "@repo/agent-runner/ClaudeCode",
) {}

export const claudeCodeLive: Layer.Layer<ClaudeCode> = Layer.succeed(ClaudeCode, {
  startup: (options) => startup({ options }),
  sessionChain: async (sessionId, cwd, store) =>
    (
      await getSessionMessages(sessionId, {
        dir: cwd,
        includeSystemMessages: true,
        ...(store === undefined ? undefined : { sessionStore: store }),
      })
    ).map((message) => message.uuid),
});
