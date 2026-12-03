import { Effect } from "effect";
import type { SandboxDeleteReach } from "../agents/session-sandboxes.js";

/** What keeps the function awake for an archive's delete in a test, which has no request to outlive: the delete forked detached. */
export const keepAwakeDetached: SandboxDeleteReach["keepAwake"] = (work) =>
  Effect.asVoid(Effect.forkDetach(work));
