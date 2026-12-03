import { Schema as EffectSchema, Option } from "effect";
import { refuses } from "./contract/base.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  liveRead,
  liveRows,
  ORDER,
} from "./live-read.js";
import { LIVE_READ, LIVE_USER_QUERY } from "./live-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber, HOSTED_API_ERROR } from "./service-wire.js";

/**
 * workspace-sandbox-moved-live.ts -- when a workspace's cloud sandbox setup or size last moved, as the host follows it for the Settings and Run menu reads that draw them: the statements the service answers, and what their rows say.
 *
 * The setup and the size are each read whole through their own GETs
 * (`workspace-sandbox-setup-wire.ts`, `workspace-sandbox-size-wire.ts`),
 * which stay as they were for every released build. This read carries what
 * says either moved, so the host asks each again as a teammate saves it:
 * the size as it stands, and the install script's, each repository's setup
 * script's, and each run action's id and when it was last saved, never a
 * script or a command. A script's last run is not followed, since it names
 * an agent the reader may not see; it is read again on focus as before. The
 * service answers it to a member of the workspace alone, and `not-found`
 * otherwise, as the GETs do.
 */

/** A row of the setup that moved: its id (the workspace's own for the install script) and when it was last saved. */
const stampRowSchema = EffectSchema.Struct({ id: EffectSchema.String, updatedAt: countedNumber });

/** One workspace's sandbox, by the workspace under `?workspaceId=`: its size where one was chosen, and when each part of its setup was last saved. */
export const WORKSPACE_SANDBOX_MOVED_READ = liveRead({
  name: LIVE_READ.WORKSPACE_SANDBOX_MOVED,
  path: HOSTED_SERVICE_PATH.LIVE_WORKSPACE_SANDBOX_MOVED,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER, workspaceId: LIVE_PARAM.TEXT },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    /** The size chosen, one row or none where the workspace never chose one. */
    size: liveRows({
      row: EffectSchema.Struct({ workspaceId: EffectSchema.String, vcpus: countedNumber }),
      key: "workspaceId",
      order: [["workspaceId", ORDER.ASC]],
    }),
    install: liveRows({ row: stampRowSchema, key: "id", order: [["id", ORDER.ASC]] }),
    setups: liveRows({ row: stampRowSchema, key: "id", order: [["id", ORDER.ASC]] }),
    runActions: liveRows({ row: stampRowSchema, key: "id", order: [["id", ORDER.ASC]] }),
  },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export type WorkspaceSandboxMovedLiveAnswer = LiveReadAnswer<typeof WORKSPACE_SANDBOX_MOVED_READ>;

/** Where a workspace's sandbox stands as the read says: each half as a stamp that moves exactly as it does, compared whole. */
export interface WorkspaceSandboxMoved {
  readonly size: string;
  readonly setup: string;
}

const readRows = EffectSchema.decodeUnknownOption(WORKSPACE_SANDBOX_MOVED_READ.rows);

/** The stamps of the read's rows; none where they are off their shape. Note that the rows come in their declared order, so equal rows make equal stamps. */
export function workspaceSandboxMovedOfLive(
  parts: Readonly<Record<string, readonly unknown[]>>,
): Option.Option<WorkspaceSandboxMoved> {
  return Option.map(readRows(parts), ({ size, install, setups, runActions }) => ({
    size: JSON.stringify(size),
    setup: JSON.stringify([install, setups, runActions]),
  }));
}
