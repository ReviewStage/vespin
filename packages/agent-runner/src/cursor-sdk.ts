import { pathToFileURL } from "node:url";
import type {
  AgentOptions,
  RunResult,
  SDKAgent,
  SDKMessage,
  SDKUserMessage,
  SendOptions,
  SteerAckOutcome,
} from "@cursor/sdk";
import { Context } from "effect";

export interface CursorRun {
  readonly stream: () => AsyncIterable<SDKMessage>;
  readonly wait: () => Promise<RunResult>;
  readonly cancel: () => Promise<void>;
  readonly steer?: ((text: string) => Promise<SteerAckOutcome>) | undefined;
}

export interface CursorAgentHandle {
  readonly send: (message: SDKUserMessage, options: SendOptions) => Promise<CursorRun>;
  readonly summarize: () => Promise<CursorRun>;
  readonly close: () => void;
}

export interface CursorService {
  readonly create: (sdk: string, options: AgentOptions) => Promise<CursorAgentHandle>;
  readonly resume: (
    sdk: string,
    agentId: string,
    options: AgentOptions,
  ) => Promise<CursorAgentHandle>;
  readonly signedIn: (sdk: string) => Promise<boolean>;
  readonly setEnvironment: (changes: Readonly<Record<string, string | undefined>>) => void;
}

type CursorModule = typeof import("@cursor/sdk");

const SIGNED_IN = "logged-in";

function handleOf(agent: SDKAgent): CursorAgentHandle {
  return {
    send: (message, options) => agent.send(message, options),
    summarize: () => agent.summarize(),
    close: () => agent.close(),
  };
}

function liveCursor(): CursorService {
  const modules = new Map<string, Promise<CursorModule>>();

  const load = (sdk: string): Promise<CursorModule> => {
    const loaded = modules.get(sdk) ?? import(pathToFileURL(sdk).href);
    modules.set(sdk, loaded);

    return loaded;
  };

  return {
    create: async (sdk, options) => handleOf(await (await load(sdk)).Agent.create(options)),
    resume: async (sdk, agentId, options) =>
      handleOf(await (await load(sdk)).Agent.resume(agentId, options)),
    signedIn: async (sdk) => (await (await load(sdk)).Cursor.auth.status()).status === SIGNED_IN,
    setEnvironment: (changes) => {
      for (const [name, value] of Object.entries(changes)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    },
  };
}

export const CursorSdk = Context.Reference<CursorService>("@repo/agent-runner/CursorSdk", {
  defaultValue: liveCursor,
});
