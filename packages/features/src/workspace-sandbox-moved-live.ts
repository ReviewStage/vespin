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

const stampRowSchema = EffectSchema.Struct({ id: EffectSchema.String, updatedAt: countedNumber });

export const WORKSPACE_SANDBOX_MOVED_READ = liveRead({
  name: LIVE_READ.WORKSPACE_SANDBOX_MOVED,
  path: HOSTED_SERVICE_PATH.LIVE_WORKSPACE_SANDBOX_MOVED,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER, workspaceId: LIVE_PARAM.TEXT },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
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

export interface WorkspaceSandboxMoved {
  readonly size: string;
  readonly setup: string;
}

const readRows = EffectSchema.decodeUnknownOption(WORKSPACE_SANDBOX_MOVED_READ.rows);

export function workspaceSandboxMovedOfLive(
  parts: Readonly<Record<string, readonly unknown[]>>,
): Option.Option<WorkspaceSandboxMoved> {
  return Option.map(readRows(parts), ({ size, install, setups, runActions }) => ({
    size: JSON.stringify(size),
    setup: JSON.stringify([install, setups, runActions]),
  }));
}
