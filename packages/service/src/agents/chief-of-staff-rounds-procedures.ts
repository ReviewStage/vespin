import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { putRoundsSetting, readRoundsSetting } from "./chief-of-staff-rounds-setting.js";

export interface ChiefOfStaffRoundsProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function chiefOfStaffRoundsProcedures(seams: ChiefOfStaffRoundsProcedureSeams) {
  const signedIn = hosted.chiefOfStaffRounds.use(accountMiddleware(seams.resolveUserId));

  return {
    read: signedIn.read.effect(function* ({ input, context: { userId } }) {
      return yield* readRoundsSetting(userId, input.agentId);
    }),

    put: signedIn.put.effect(function* ({ input, context: { userId } }) {
      return yield* putRoundsSetting(userId, input);
    }),
  };
}
