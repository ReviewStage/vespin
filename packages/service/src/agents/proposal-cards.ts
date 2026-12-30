import { INBOX_ASK, INBOX_BOUNDS, SETUP_CARD } from "@repo/features/inbox-wire";
import {
  PROPOSAL_KEY_OF,
  SETUP_PROPOSAL_KIND,
  type SetupProposal,
} from "@repo/features/setup-proposal-wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Result, Schema } from "effect";
import { type AgentCall, agentToolRejected, callerAgent } from "./agent-tools.js";
import type { InboxSandboxDoor } from "./coder-host/inbox-image.js";
import { setupCardPosted } from "./settings-tool.js";
import { type SetupAddressee, setupAddresseeOf } from "./setup-addressee.js";

export const PROPOSE_INPUT = Schema.optionalKey(
  describeWire(
    Schema.Boolean,
    "true to propose it rather than make it: the member who started you gets a card to approve " +
      "it as it stands or edit it first, and nothing is made until they do. Propose one the " +
      "member didn't ask for outright; leave it out to make one they asked for.",
  ),
);

const PROPOSAL_TITLE_LEAD = {
  [SETUP_PROPOSAL_KIND.AUTOMATION]: "New automation: ",
  [SETUP_PROPOSAL_KIND.MANAGER]: "New Manager: ",
} as const satisfies Record<SetupProposal["kind"], string>;

const PROPOSAL_NOUN = {
  [SETUP_PROPOSAL_KIND.AUTOMATION]: "the automation",
  [SETUP_PROPOSAL_KIND.MANAGER]: "the Manager",
} as const satisfies Record<SetupProposal["kind"], string>;

const PROPOSAL_UNAVAILABLE =
  "Not proposed: the card could not be sent just now. The call may be made again.";

function clipped(words: string, max: number): string {
  return words.length <= max ? words : `${words.slice(0, max - 1)}…`;
}

const PROPOSAL_NO_MANAGER = "Not proposed: only a Manager proposes.";

export function proposalAddresseeOf(call: AgentCall, fromMessage: string | undefined) {
  const manager = callerAgent(call.caller);

  if (manager === undefined) return Effect.succeed(Result.fail(PROPOSAL_NO_MANAGER));

  return Effect.catch(setupAddresseeOf(manager, fromMessage), () =>
    Effect.succeed(Result.fail(PROPOSAL_UNAVAILABLE)),
  );
}

export function proposalCardPosted(
  call: AgentCall,
  addressee: SetupAddressee,
  sandbox: InboxSandboxDoor,
  proposed: {
    readonly subject: string;
    readonly name: string;
    readonly detail?: string | undefined;
    readonly proposal: SetupProposal;
  },
) {
  const { subject, name, proposal } = proposed;
  const lead = PROPOSAL_TITLE_LEAD[proposal.kind];

  const detail = clipped(
    (proposed.detail ?? "").replace(/\s+/gu, " ").trim(),
    INBOX_BOUNDS.MAX_OPTION_DETAIL_CHARS,
  );

  const ask = {
    type: INBOX_ASK.SETUP,
    card: SETUP_CARD.CONFIRM,
    key: PROPOSAL_KEY_OF[proposal.kind],
    title: `${lead}${clipped(name, INBOX_BOUNDS.MAX_TITLE_CHARS - lead.length)}`,
    change: { from: "", to: clipped(name, INBOX_BOUNDS.MAX_FIELD_VALUE_CHARS) },
    subject,
    ...(detail === "" ? undefined : { detail }),
    proposal,
  } as const;

  return Effect.catch(
    setupCardPosted(
      call,
      addressee,
      ask,
      `Create ${PROPOSAL_NOUN[proposal.kind]} ${name}? Approve it to create it as proposed.`,
      sandbox,
    ),
    () => Effect.succeed(agentToolRejected(PROPOSAL_UNAVAILABLE)),
  );
}
