import {
  portForwardingAnswerSchema,
  portForwardSetParamsSchema,
  portShareSetParamsSchema,
} from "@repo/features/port-forward-acts";
import { ACT } from "@repo/sync";
import { contractOf, declaredActs, hostAct } from "./declared-act.js";

export const PORT_FORWARD_ACTS = declaredActs({
  PORT_FORWARD_SET: hostAct({
    input: portForwardSetParamsSchema,
    output: portForwardingAnswerSchema,
    refusal: "Could not forward this port.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
  PORT_SHARE_SET: hostAct({
    input: portShareSetParamsSchema,
    output: portForwardingAnswerSchema,
    refusal: "Could not share this port.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
});

export const portForwardActsContract = contractOf(PORT_FORWARD_ACTS);
