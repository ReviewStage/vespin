import { unusedWorkspaceDriveRepositories } from "@repo/database/models/workspace-drive-repositories";
import { Effect } from "effect";
import { unusedSince, workspaceDriveCleanupPublished } from "./workspace-drive-builds.js";

export const publishWorkspaceDriveCleanups = Effect.fn("web/publishWorkspaceDriveCleanups")(
  function* () {
    const unused = yield* unusedWorkspaceDriveRepositories(yield* unusedSince);

    yield* Effect.forEach(unused, (each) => workspaceDriveCleanupPublished(each.workspaceId), {
      discard: true,
    });

    yield* Effect.logInfo(`workspace drive cleanups published: ${unused.length}`);

    return { published: unused.length };
  },
);
