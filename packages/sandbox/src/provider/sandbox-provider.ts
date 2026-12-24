import type { Effect } from "effect";
import type {
  CommandAsk,
  CommandRun,
  ListedSandbox,
  OpenedSandbox,
  SandboxCreate,
  SandboxError,
  SandboxFile,
  SandboxRoute,
  SandboxSnapshot,
  SandboxTarget,
} from "../vocabulary.js";

export interface SandboxProvider {
  readonly name: string;
  readonly create: (ask: SandboxCreate) => Effect.Effect<OpenedSandbox, SandboxError>;
  readonly find: (name: string) => Effect.Effect<ListedSandbox | undefined, SandboxError>;
  readonly start: (name: string) => Effect.Effect<OpenedSandbox | undefined, SandboxError>;
  readonly stop: (target: SandboxTarget) => Effect.Effect<void, SandboxError>;
  readonly destroy: (name: string) => Effect.Effect<void, SandboxError>;
  readonly run: (target: SandboxTarget, ask: CommandAsk) => Effect.Effect<CommandRun, SandboxError>;
  readonly writeFiles: (
    target: SandboxTarget,
    files: readonly SandboxFile[],
  ) => Effect.Effect<void, SandboxError>;
  readonly readFile: (
    target: SandboxTarget,
    path: string,
    maxBytes: number,
  ) => Effect.Effect<Uint8Array | undefined, SandboxError>;
  readonly openPort: (
    target: SandboxTarget,
    port: number,
  ) => Effect.Effect<SandboxRoute, SandboxError>;
  readonly snapshot:
    | ((target: SandboxTarget) => Effect.Effect<SandboxSnapshot, SandboxError>)
    | undefined;
}
