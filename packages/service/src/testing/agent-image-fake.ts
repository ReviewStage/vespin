import { Effect } from "effect";
import type { AgentImageService, ImageFile } from "../agents/coder-host/agent-image.js";

export const FIXTURE_BASE_SNAPSHOT = "snap_base_fixture";

export function fixtureAgentImage(runner: readonly ImageFile[] = []): AgentImageService {
  return {
    runner: Effect.succeed(runner),
    provision: Effect.succeed({ hash: "fixture", files: [] }),
    base: () => Effect.succeed({ snapshotId: FIXTURE_BASE_SNAPSHOT, holdsUser: true }),
    baseGone: () => Effect.void,
    fromBase: () => (create) => create({ snapshotId: FIXTURE_BASE_SNAPSHOT, holdsUser: true }),
  };
}
