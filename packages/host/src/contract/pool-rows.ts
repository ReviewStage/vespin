import { LIVE_READ } from "@repo/features/live-wire";
import { ACT } from "@repo/sync";
import { Schema } from "effect";
import {
  poolRowsFollowSchema,
  poolRowsOlderSchema,
  poolThreadKeySchema,
  poolTurnsFollowSchema,
  poolTurnsKeySchema,
} from "../pool-rows.js";
import { contractOf, declaredActs, hostAct } from "./declared-act.js";
import { followsContractOf, HOLD, liveFollow, liveFollows } from "./live-follow.js";

export const POOL_ACTS = declaredActs({
  POOL_ROWS_OLDER: hostAct({
    input: poolRowsOlderSchema,
    output: Schema.Struct({ more: Schema.Boolean }),
    refusal: "Could not read earlier rows on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: { more: true },
  }),
  POOL_THREAD_OLDER: hostAct({
    input: poolThreadKeySchema,
    output: Schema.Struct({ more: Schema.Boolean }),
    refusal: "Could not read earlier replies on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: { more: true },
  }),
  POOL_TURNS_OLDER: hostAct({
    input: poolTurnsKeySchema,
    output: Schema.Struct({ more: Schema.Boolean }),
    refusal: "Could not read earlier turns on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: { more: true },
  }),
});

export const POOL_FOLLOWS = liveFollows({
  POOL_ROWS_FOLLOW: liveFollow({
    slice: LIVE_READ.POOL_ROWS,
    hold: HOLD.WINDOW,
    key: poolRowsFollowSchema,
    refusal: "Could not read those rows on this system.",
    panelOnly: true,
    retry: {
      name: "POOL_ROWS_RETRY",
      refusal: "Could not read those rows again on this system.",
    },
  }),
  POOL_THREAD_FOLLOW: liveFollow({
    slice: LIVE_READ.POOL_THREAD,
    hold: HOLD.WINDOW,
    key: poolThreadKeySchema,
    refusal: "Could not read that thread on this system.",
    panelOnly: true,
    retry: {
      name: "POOL_THREAD_RETRY",
      refusal: "Could not read that thread again on this system.",
    },
  }),
  POOL_TURNS_FOLLOW: liveFollow({
    slice: LIVE_READ.POOL_TURNS,
    hold: HOLD.WINDOW,
    key: poolTurnsFollowSchema,
    refusal: "Could not read that transcript on this system.",
    panelOnly: true,
    retry: {
      name: "POOL_TURNS_RETRY",
      refusal: "Could not read that transcript again on this system.",
    },
  }),
});

export const poolActsContract = {
  ...contractOf(POOL_ACTS),
  ...followsContractOf(POOL_FOLLOWS),
};
