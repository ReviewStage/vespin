import { LIVE_READ } from "@repo/features/live-wire";
import { poolRowsKeySchema } from "../pool-rows.js";
import { followsContractOf, HOLD, liveFollow, liveFollows } from "./live-follow.js";

export const POOL_FOLLOWS = liveFollows({
  POOL_ROWS_FOLLOW: liveFollow({
    slice: LIVE_READ.POOL_ROWS,
    hold: HOLD.WINDOW,
    key: poolRowsKeySchema,
    refusal: "Could not read those rows on this system.",
    panelOnly: true,
  }),
});

export const poolActsContract = followsContractOf(POOL_FOLLOWS);
