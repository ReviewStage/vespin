import { ACT } from "@repo/sync";
import { Schema } from "effect";
import { viewPointedSchema } from "../warm-view.js";
import { contractOf, declaredActs, hostAct } from "./declared-act.js";

export const VIEW_ACTS = declaredActs({
  VIEW_WARM: hostAct({
    input: viewPointedSchema,
    output: Schema.Void,
    refusal: "Could not read that view ahead on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: undefined,
  }),
});

export const viewActsContract = contractOf(VIEW_ACTS);
