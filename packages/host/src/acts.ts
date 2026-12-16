import { PRODUCT_NAME } from "@repo/features/product-name";
import { andList } from "@repo/features/words";
import { workspaceInvitationSchema } from "@repo/features/workspace-invitation-wire";
import { WORKSPACE_RULE_BOUNDS } from "@repo/features/workspace-rule-wire";
import {
  formerMemberSchema,
  WORKSPACE_BOUNDS,
  WORKSPACE_ROLE,
  WORKSPACE_SLUG_PROBLEM,
  type Workspace,
  type WorkspaceSlugProblem,
  workspaceMemberSchema,
} from "@repo/features/workspace-wire";
import { isGithubHost } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { PORT_ACT_KIND } from "./contract/kinds.js";

export const ACT_KIND = PORT_ACT_KIND;

export const ACCOUNT_DELETE_SESSION_EXPIRED_REFUSAL =
  "You signed in too long ago to delete the account. Sign out and back in, then delete it again." as const;

export const ACCOUNT_DELETE_UNCONFIRMED_REFUSAL =
  "Couldn't confirm whether the account was deleted. Check your connection, then try again." as const;

export function accountDeleteRefusalWords(cause: unknown): string {
  const said = cause instanceof Error ? cause.message : undefined;

  if (said === ACCOUNT_DELETE_SESSION_EXPIRED_REFUSAL) {
    return "The account could not be deleted. Sign out and back in, then delete it again.";
  }

  if (said === ACCOUNT_DELETE_UNCONFIRMED_REFUSAL) return ACCOUNT_DELETE_UNCONFIRMED_REFUSAL;

  return "The account could not be deleted. Try again.";
}

export function accountDeleteWorkspacesWords(
  workspaces: readonly Workspace[] | undefined,
  listKnown: boolean,
): string | undefined {
  if (workspaces === undefined || !listKnown) {
    return "Workspaces you own and are the only member of are also deleted, with everything in them.";
  }

  const names = workspaces
    .filter(({ role, memberCount }) => role === WORKSPACE_ROLE.OWNER && memberCount === 1)
    .map(({ name }) => name);

  return names.length > 0 ? `Also deleted, with everything in them: ${andList(names)}.` : undefined;
}

export const WORKSPACE_NOT_PERMITTED_REFUSAL =
  "Your role in this workspace does not allow that." as const;

export const WORKSPACE_RULES_FULL_REFUSAL =
  `This workspace already holds ${WORKSPACE_RULE_BOUNDS.MAX_PINNED} rules. Delete or merge one first.` as const;

export const WORKSPACE_SLUG_REFUSAL = {
  [WORKSPACE_SLUG_PROBLEM.MALFORMED]: `Use lowercase letters and numbers, with single hyphens between them, up to ${WORKSPACE_BOUNDS.MAX_SLUG_CHARS} characters.`,
  [WORKSPACE_SLUG_PROBLEM.RESERVED]: "That link is reserved. Choose another.",
  [WORKSPACE_SLUG_PROBLEM.TAKEN]: "Another workspace already uses that link.",
} as const satisfies Record<WorkspaceSlugProblem, string>;

const _workspaceMembersSchema = EffectSchema.Array(workspaceMemberSchema);
const _formerMembersSchema = EffectSchema.Array(formerMemberSchema);

const _workspaceInvitationsSchema = EffectSchema.Array(workspaceInvitationSchema);

export const GITHUB_LAST_SIGN_IN_REFUSAL =
  `GitHub is the only way you sign in to this ${PRODUCT_NAME} account, so it cannot be disconnected.` as const;

export const ALREADY_INVITED_REFUSAL =
  "That address is already in this workspace or invited." as const;

function exactText(max: number): EffectSchema.Codec<string, string> {
  return EffectSchema.String.check(
    EffectSchema.makeFilter((value) => value.trim().length > 0),
    EffectSchema.isMaxLength(max),
  );
}

export const exactId = exactText(512);

export const COLORED_CODE_MAX_CHARS = 20_000;

export const FENCE_LANGUAGE_MAX_CHARS = 32;

const HTTPS_HOST = /^https:\/\/([^/?#]+)\//u;

function onGithub(address: string): boolean {
  const host = HTTPS_HOST.exec(address)?.[1];

  return host !== undefined && isGithubHost(host);
}

export const githubAddress = EffectSchema.String.check(
  EffectSchema.isMaxLength(2_048),
  EffectSchema.makeFilter(onGithub),
);

export const isGitHubAddress: (address: string) => boolean = EffectSchema.is(githubAddress);

const WEB_ADDRESS = /^https?:\/\//iu;

const webAddress = EffectSchema.String.check(
  EffectSchema.isMaxLength(2_048),
  EffectSchema.isPattern(WEB_ADDRESS),
  EffectSchema.makeFilter((address) => URL.canParse(address)),
);

export const isWebAddress: (address: string) => boolean = EffectSchema.is(webAddress);

const MAIL_ADDRESS = /^mailto:/iu;

const mailAddress = EffectSchema.String.check(
  EffectSchema.isMaxLength(2_048),
  EffectSchema.isPattern(MAIL_ADDRESS),
  EffectSchema.makeFilter((address) => URL.canParse(address)),
);

export const isMailAddress: (address: string) => boolean = EffectSchema.is(mailAddress);

export const openableAddress = EffectSchema.Union([webAddress, mailAddress]);
