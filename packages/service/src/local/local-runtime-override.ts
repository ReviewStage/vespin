import type { Sandbox } from "@repo/sandbox";
import type { Layer } from "effect";
import type { AgentImage } from "../agents/coder-host/agent-image.js";
import type { NativeAgentSessions } from "../agents/coder-host/runtime-sessions.js";
import type { ModelCatalog } from "../providers/model-catalog.js";
import type { WebServices } from "../runtime.js";
import { localServerRefusal } from "./local-server-guard.js";

export interface LocalRuntimeOverride {
  readonly sandbox?: Layer.Layer<Sandbox>;
  readonly nativeAgentSessions?: Layer.Layer<NativeAgentSessions, never, WebServices | AgentImage>;
  readonly modelCatalog?: Layer.Layer<ModelCatalog>;
}

const NONE: LocalRuntimeOverride = {};

let handed: LocalRuntimeOverride = NONE;

/** @public */
export function overrideLocalRuntime(override: LocalRuntimeOverride): void {
  handed = override;
}

export function localRuntimeOverride(
  variables: Readonly<Record<string, string | undefined>>,
): LocalRuntimeOverride {
  return localServerRefusal(variables) === undefined ? handed : NONE;
}
