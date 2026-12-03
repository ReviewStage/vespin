import { Effect } from "effect";
import type { SandboxDeleteReach } from "../agents/session-sandboxes.js";

export const keepAwakeDetached: SandboxDeleteReach["keepAwake"] = (work) =>
  Effect.asVoid(Effect.forkDetach(work));
