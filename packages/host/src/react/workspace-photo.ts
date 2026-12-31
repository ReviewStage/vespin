import { LIVE_READ } from "@repo/features/live-wire";
import { liveReadQuery } from "./live-read-query.js";

export function workspacePhotoQuery(workspaceId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.WORKSPACE_PHOTOS,
    workspaceId === undefined ? undefined : { ids: [workspaceId] },
  );
}
