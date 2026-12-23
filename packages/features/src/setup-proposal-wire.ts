import { Schema as EffectSchema, Option, Struct } from "effect";
import { agentRunsOnRequestSchema } from "./agent-wire.js";
import { automationCreateRequestSchema } from "./automation-wire.js";
import { managerCreateRequestSchema } from "./manager-wire.js";

export const PROPOSAL_SETUP_KEY = {
  AUTOMATION: "automation-create",
  MANAGER: "manager-create",
} as const;

export type ProposalSetupKey = (typeof PROPOSAL_SETUP_KEY)[keyof typeof PROPOSAL_SETUP_KEY];

export const SETUP_PROPOSAL_KIND = {
  AUTOMATION: "automation",
  MANAGER: "manager",
} as const;

const automationProposalSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(SETUP_PROPOSAL_KIND.AUTOMATION),
  request: automationCreateRequestSchema.mapFields(
    Struct.omit(["id", "taskId", "workspaceId", "proposal"]),
  ),
  runsOn: EffectSchema.NullOr(agentRunsOnRequestSchema),
});

const managerProposalSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(SETUP_PROPOSAL_KIND.MANAGER),
  request: managerCreateRequestSchema.mapFields(
    Struct.omit(["id", "idempotencyKey", "workspaceId", "proposal"]),
  ),
});

const setupProposalSchema = EffectSchema.Union([automationProposalSchema, managerProposalSchema]);

export const PRIVATE_PROPOSAL_API_VERSION = 33;

export type SetupProposal = typeof setupProposalSchema.Type;

export type AutomationProposal = typeof automationProposalSchema.Type;

export type ManagerProposal = typeof managerProposalSchema.Type;

export const PROPOSAL_KEY_OF = {
  [SETUP_PROPOSAL_KIND.AUTOMATION]: PROPOSAL_SETUP_KEY.AUTOMATION,
  [SETUP_PROPOSAL_KIND.MANAGER]: PROPOSAL_SETUP_KEY.MANAGER,
} as const;

const PROPOSAL_KEYS: ReadonlySet<string> = new Set(Object.values(PROPOSAL_SETUP_KEY));

function isProposalSetupKey(key: string): key is ProposalSetupKey {
  return PROPOSAL_KEYS.has(key);
}

const readProposal = EffectSchema.decodeUnknownOption(setupProposalSchema);

export function setupProposalOf(ask: {
  readonly key: string;
  readonly proposal?: unknown;
}): SetupProposal | undefined {
  if (!isProposalSetupKey(ask.key)) return undefined;
  const read = readProposal(ask.proposal);

  return Option.isSome(read) && PROPOSAL_KEY_OF[read.value.kind] === ask.key
    ? read.value
    : undefined;
}

export function setupProposalName(proposal: SetupProposal): string {
  return proposal.request.name;
}
