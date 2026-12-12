import type { DatabaseServices } from "@repo/database/core/query";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { githubRepositoryFullNameSchema } from "@repo/features/github-repositories-wire";
import { INBOX_ASK, INBOX_BOUNDS, type InboxSetupAsk, SETUP_CARD } from "@repo/features/inbox-wire";
import {
  INTEGRATION_NAME,
  integrationAccountLabel,
  integrationConnectionOf,
  integrationRenameRequestSchema,
} from "@repo/features/integration-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SETUP_RESULT } from "@repo/features/tool-call-model";
import { workspaceInviteRequestSchema } from "@repo/features/workspace-invitation-wire";
import { managesWorkspace, removesMember } from "@repo/features/workspace-role";
import {
  WORKSPACE_SETUP_ACTION,
  WORKSPACE_SETUP_KEY,
  WORKSPACE_SETUP_SUBJECT,
  type WorkspaceSetupAction,
  type WorkspaceSetupKey,
  type WorkspaceSetupSubject,
} from "@repo/features/workspace-setup-wire";
import {
  WORKSPACE_ROLE,
  workspaceMemberRoleSchema,
  workspacePhotoSetRequestSchema,
} from "@repo/features/workspace-wire";
import type { SandboxRegistry } from "@repo/sandbox";
import { SETTINGS_PAGE } from "@repo/settings";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { ACTION_RESULT_STATUS, type UnparsedWireValue } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import type { HttpClient } from "effect/http";
import { answeredWorkspace } from "../accounts/workspace-access.js";
import { workspaceInvitationsRead } from "../accounts/workspace-invitation-operations.js";
import { workspaceMembersRead, workspacePhotoSet } from "../accounts/workspace-operations.js";
import { HOSTED_API_ERROR } from "../core.js";
import { listCustomMcpServersAnswer } from "../custom-mcp/custom-mcp-servers.js";
import { deploymentOrigin } from "../deployment-origin.js";
import type { GitHubApp } from "../github/github-app.js";
import { pinRepository, readRepositoryPins } from "../github/repository-pins.js";
import {
  listWorkspaceRepositories,
  setWorkspaceAppRepository,
  setWorkspaceTokenRepository,
  workspaceTokenRepositories,
} from "../github/workspace-repositories.js";
import { type HostedRefusal, hostedStoreOrUnavailable } from "../http/http-effect.js";
import { integrationAccountSeams } from "../integrations/integration-account-seams.js";
import type { IntegrationConnect } from "../integrations/integration-connect.js";
import { readIntegrationConnections } from "../integrations/integration-store.js";
import {
  renameAccount,
  statusesAnswer,
  type ToolsCache,
  toolsAnswer,
  type UnnamedHold,
} from "../integrations/integrations-procedures.js";
import { mcpClientsRead } from "../member-mcp/mcp-client-operations.js";
import { memberMcpResourceUrl } from "../member-mcp/resource.js";
import type { SlackApp } from "../slack/slack-app.js";
import type { SlackBot } from "../slack/slack-bot.js";
import {
  readSlackBot,
  SlackBotUpdateUnconfirmed,
  updateSlackBot,
} from "../slack/slack-bot-operations.js";
import type { SentryApp } from "../triggers/sentry/sentry-app-config.js";
import { readWorkspaceSentry } from "../triggers/sentry/sentry-installations.js";
import { listWorkspaceEnvironment } from "../workspace-environment/workspace-environment.js";
import { type AgentCall, agentToolRejected, callerAgent } from "./agent-tools.js";
import type { InboxSandboxDoor } from "./coder-host/inbox-image.js";
import { setupCardPosted } from "./settings-tool.js";

type SetupServices =
  | DatabaseServices
  | HttpClient.HttpClient
  | SandboxRegistry
  | GitHubApp
  | IntegrationConnect
  | SlackBot
  | SlackApp
  | SentryApp;

type SetupFailure = HostedRefusal | SlackBotUpdateUnconfirmed;

type SetupWork<A> = Effect.Effect<A, SetupFailure, SetupServices>;

const UNNAMED: UnnamedHold = new Map();

const TOOLS: ToolsCache = new Map();

const S = WORKSPACE_SETUP_SUBJECT;

const A = WORKSPACE_SETUP_ACTION;

const WORDS_FIELD = Schema.String.check(
  Schema.isNonEmpty(),
  Schema.isMaxLength(INBOX_BOUNDS.MAX_FIELD_VALUE_CHARS),
);

const SETUP_INPUT = Schema.Struct({
  action: describeWire(
    Schema.Literals(Object.values(WORKSPACE_SETUP_ACTION)),
    "list reads what stands; add, change, and remove act on one, named by id.",
  ),
  subject: describeWire(
    Schema.Literals(Object.values(WORKSPACE_SETUP_SUBJECT)),
    "What to act on. members: list, change (id, role), remove (id). invitations: list, " +
      "add (email, role), remove (id). workspace-photo: change (photo, or null to remove). " +
      "integrations: list, change (id, name), remove (id). integration-tools: list (id). " +
      "slack-bot: list, add (id: a channel, repository) joins it, remove (id) leaves it, " +
      "change (repository, with id for a channel's, without for the default; or checked, " +
      "without id, for the member's own Slack notifications). sentry: list, " +
      "remove (id). environment: list, add (posts a card to Settings, since a value is a " +
      "secret), remove (id). mcp-servers: list, add (a card, as environment), remove (id). " +
      "mcp-clients: list, remove (id). repositories: list, add (id) pins one, remove (id) " +
      "unpins it, change (id, checked) chooses whether the GitHub App's agents reach it. " +
      "token-repositories: list, add (id), remove (id): what a classic token may push to.",
  ),
  id: Schema.optionalKey(
    describeWire(
      WORDS_FIELD,
      "Which one, as list answers it: a userId, an invitation's id, a connection, a channel's id, an installation's id, a variable's or a server's name, a client's id, or owner/name.",
    ),
  ),
  email: Schema.optionalKey(
    describeWire(WORDS_FIELD, "For invitations add: the address to invite."),
  ),
  role: Schema.optionalKey(
    describeWire(
      Schema.Literals([WORKSPACE_ROLE.ADMIN, WORKSPACE_ROLE.MEMBER]),
      "For members change and invitations add: admin or member.",
    ),
  ),
  name: Schema.optionalKey(
    describeWire(WORDS_FIELD, "For integrations change: the account's new name."),
  ),
  repository: Schema.optionalKey(
    describeWire(
      Schema.NullOr(WORDS_FIELD),
      "For slack-bot: owner/name of a repository the workspace reaches, or null for none.",
    ),
  ),
  checked: Schema.optionalKey(
    describeWire(
      Schema.Boolean,
      "For repositories change: true to let the App's agents reach it; for slack-bot change: " +
        "the member's Slack notifications on or off.",
    ),
  ),
  photo: Schema.optionalKey(
    describeWire(
      Schema.NullOr(Schema.String),
      "For workspace-photo change: a base64 data: URL of a PNG, JPEG, or WebP image.",
    ),
  ),
});

type SetupInput = typeof SETUP_INPUT.Type;

const readInput = Schema.decodeUnknownResult(SETUP_INPUT);

export const WORKSPACE_SETUP_TOOL = {
  name: AGENT_TOOL.WORKSPACE_SETUP,
  description:
    `Read and change the member's ${PRODUCT_NAME} workspace as Settings would: its members ` +
    "and invitations, integrations, Slack bot, Sentry, environment variables, MCP servers " +
    "and clients, and repositories, with the member's own role. A list or a reversible " +
    "change is done at once. Inviting, a role change, and every remove post a card in your " +
    "chat, and nothing changes until they press it; its answer reaches you as a message. A " +
    "secret never passes through you: adding a variable or a server posts a card that opens " +
    "Settings. Act only on what they asked for.",
  inputSchema: SETUP_INPUT,
} as const;

const SETUP_REFUSAL = {
  UNREADABLE: "Not run: the input could not be read; check it against the tool's schema.",
  NO_MANAGER: "Not run: only a Manager sets up the workspace.",
  NOT_TAKEN:
    "Not run: that subject does not take that action; the tool's schema lists what each takes.",
  NEEDS: (field: string) => `Not run: this takes ${field}.`,
  NOT_FOUND: "Not run: there is no such one; list names them.",
  NOT_PERMITTED: "Not run: the member's role in the workspace does not allow it.",
  ALREADY: "Not run: that address is already a member's or already invited.",
  INVALID: "Not run: the value is not one it takes.",
  UNCONFIRMED: "The change was sent, but could not be read back; list it before trying again.",
  UNAVAILABLE: "Not run: it could not be reached just now. The call may be made again.",
} as const;

const isInvitedEmail = Schema.is(workspaceInviteRequestSchema.fields.email);

const isRepositoryName = Schema.is(githubRepositoryFullNameSchema);

const decodeLabel = Schema.decodeUnknownOption(integrationRenameRequestSchema.fields.label);

const TITLE_ELLIPSIS = "…";

function titled(words: string): string {
  return words.length <= INBOX_BOUNDS.MAX_TITLE_CHARS
    ? words
    : `${words.slice(0, INBOX_BOUNDS.MAX_TITLE_CHARS - TITLE_ELLIPSIS.length)}${TITLE_ELLIPSIS}`;
}

const isPhoto = Schema.is(workspacePhotoSetRequestSchema.fields.photo);

const isAssignable = Schema.is(workspaceMemberRoleSchema.fields.role);

interface Reach {
  readonly userId: string;
  readonly workspaceId: string;
}

interface Card {
  readonly key:
    | WorkspaceSetupKey
    | typeof SETTINGS_SEARCH_ROW.ENVIRONMENT_VARIABLES
    | typeof SETTINGS_PAGE.CONNECTED_ACCOUNTS;
  readonly title: string;
  readonly text: string;
  readonly detail?: string;
  readonly subject?: string;
  readonly change?: { readonly from: string; readonly to: string };
}

function refusalWords(refusal: HostedRefusal): string {
  switch (refusal.error) {
    case HOSTED_API_ERROR.NOT_FOUND:
      return SETUP_REFUSAL.NOT_FOUND;
    case HOSTED_API_ERROR.NOT_PERMITTED:
      return SETUP_REFUSAL.NOT_PERMITTED;
    case HOSTED_API_ERROR.ALREADY_INVITED:
      return SETUP_REFUSAL.ALREADY;
    case HOSTED_API_ERROR.INVALID_REQUEST:
      return SETUP_REFUSAL.INVALID;
    default:
      return SETUP_REFUSAL.UNAVAILABLE;
  }
}

function accepted<A extends object>(answer: A) {
  return { status: ACTION_RESULT_STATUS.ACCEPTED, ...answer };
}

function rejected(reason: string) {
  return Effect.succeed(agentToolRejected(reason));
}

function origin(): string | undefined {
  const own = deploymentOrigin();

  return own === undefined ? undefined : new URL(own).origin;
}

const managed = Effect.fnUntraced(function* (reach: Reach) {
  const workspace = yield* answeredWorkspace(reach.userId, reach.workspaceId);

  return managesWorkspace(workspace) ? workspace : yield* Effect.fail(NOT_PERMITTED);
});

const NOT_PERMITTED: HostedRefusal = { error: HOSTED_API_ERROR.NOT_PERMITTED };

const NOT_FOUND: HostedRefusal = { error: HOSTED_API_ERROR.NOT_FOUND };

function cardPosted(call: AgentCall, card: Card, sandbox: InboxSandboxDoor) {
  const ask: InboxSetupAsk = {
    type: INBOX_ASK.SETUP,
    card: card.change === undefined ? SETUP_CARD.HAND_OFF : SETUP_CARD.CONFIRM,
    key: card.key,
    title: card.title,
    ...(card.detail === undefined ? undefined : { detail: card.detail }),
    ...(card.change === undefined ? undefined : { change: card.change }),
    ...(card.subject === undefined ? undefined : { subject: card.subject }),
  };

  return setupCardPosted(call, ask, card.text, sandbox);
}

const memberCard = Effect.fnUntraced(function* (
  reach: Reach,
  input: SetupInput,
  removing: boolean,
) {
  const { id, role } = input;

  if (id === undefined) return SETUP_REFUSAL.NEEDS("id");

  if (!removing && (role === undefined || !isAssignable(role))) return SETUP_REFUSAL.NEEDS("role");
  const workspace = yield* managed(reach);
  const { members } = yield* workspaceMembersRead(reach.userId, reach.workspaceId);
  const member = members.find((each) => each.userId === id);

  if (member === undefined) return yield* Effect.fail(NOT_FOUND);

  const allowed = removing
    ? removesMember(workspace.role, member.role)
    : workspace.role === WORKSPACE_ROLE.OWNER && member.role !== WORKSPACE_ROLE.OWNER;

  if (!allowed) return yield* Effect.fail(NOT_PERMITTED);

  if (removing) {
    return {
      key: WORKSPACE_SETUP_KEY.MEMBER_REMOVE,
      title: member.name,
      subject: member.userId,
      detail: "They lose the workspace at once; coming back takes a new invitation.",
      change: { from: member.role, to: "removed" },
      text: `Remove ${member.name} from the workspace?`,
    } satisfies Card;
  }

  return {
    key: WORKSPACE_SETUP_KEY.MEMBER_ROLE,
    title: member.name,
    subject: member.userId,
    change: { from: member.role, to: role ?? member.role },
    text: `Make ${member.name} ${role === WORKSPACE_ROLE.ADMIN ? "an admin" : "a member"}?`,
  } satisfies Card;
});

const invitationCard = Effect.fnUntraced(function* (
  reach: Reach,
  input: SetupInput,
  adding: boolean,
  from: string,
) {
  const workspace = yield* managed(reach);

  if (adding) {
    const { email, role } = input;

    if (email === undefined || !isInvitedEmail(email)) return SETUP_REFUSAL.NEEDS("email");

    if (role === undefined) return SETUP_REFUSAL.NEEDS("role");

    if (role === WORKSPACE_ROLE.ADMIN && workspace.role !== WORKSPACE_ROLE.OWNER) {
      return yield* Effect.fail(NOT_PERMITTED);
    }

    return {
      key: WORKSPACE_SETUP_KEY.INVITE,
      title: titled(email),
      subject: email,
      detail: `As ${role === WORKSPACE_ROLE.ADMIN ? "an admin" : "a member"}; the invitation is emailed and expires in 48 hours.`,
      change: { from: "not invited", to: role },
      text: `Invite ${email} to the workspace?`,
    } satisfies Card;
  }

  if (input.id === undefined) return SETUP_REFUSAL.NEEDS("id");
  const { invitations } = yield* workspaceInvitationsRead(reach.userId, reach.workspaceId, from);
  const invitation = invitations.find((each) => each.id === input.id);

  if (invitation === undefined) return yield* Effect.fail(NOT_FOUND);

  return {
    key: WORKSPACE_SETUP_KEY.INVITATION_CANCEL,
    title: titled(`${invitation.email}'s invitation`),
    subject: invitation.id,
    detail: "Its accept link stops working.",
    change: { from: "invited", to: "canceled" },
    text: `Cancel the invitation to ${invitation.email}?`,
  } satisfies Card;
});

const integrationCard = Effect.fnUntraced(function* (reach: Reach, id: string) {
  const rows = yield* hostedStoreOrUnavailable(readIntegrationConnections(reach.userId));
  const row = rows.find((each) => each.connectionName === id);

  if (row === undefined) return yield* Effect.fail(NOT_FOUND);

  const label = integrationAccountLabel({
    connection: row.connectionName,
    ...(row.label === undefined ? undefined : { label: row.label }),
  });

  const name = `${INTEGRATION_NAME[row.provider]} (${label})`;

  return {
    key: WORKSPACE_SETUP_KEY.INTEGRATION_DISCONNECT,
    title: name,
    subject: row.connectionName,
    detail: "Its tools stop working until it is connected again.",
    change: { from: "connected", to: "disconnected" },
    text: `Disconnect ${name}?`,
  } satisfies Card;
});

const sentryCard = Effect.fnUntraced(function* (reach: Reach, id: string) {
  yield* managed(reach);
  const sentry = yield* readWorkspaceSentry(reach.userId, reach.workspaceId);
  const installation = sentry.installations.find((each) => each.installationId === id);

  if (installation === undefined) return yield* Effect.fail(NOT_FOUND);

  return {
    key: WORKSPACE_SETUP_KEY.SENTRY_DISCONNECT,
    title: `Sentry (${installation.account ?? id})`,
    subject: id,
    detail: "Its issues and alerts stop reaching the workspace's automations.",
    change: { from: "connected", to: "disconnected" },
    text: "Disconnect Sentry from the workspace?",
  } satisfies Card;
});

const variableCard = Effect.fnUntraced(function* (reach: Reach, id: string) {
  yield* managed(reach);
  const { variables } = yield* listWorkspaceEnvironment(undefined, reach.userId, reach.workspaceId);

  if (!variables.some((each) => each.name === id)) return yield* Effect.fail(NOT_FOUND);

  return {
    key: WORKSPACE_SETUP_KEY.VARIABLE_DELETE,
    title: id,
    subject: id,
    detail: "New cloud agents start without it.",
    change: { from: "set", to: "deleted" },
    text: `Delete the environment variable ${id}?`,
  } satisfies Card;
});

const serverCard = Effect.fnUntraced(function* (reach: Reach, id: string) {
  const { servers } = yield* listCustomMcpServersAnswer(reach.userId);

  if (!servers.some((each) => each.name === id)) return yield* Effect.fail(NOT_FOUND);

  return {
    key: WORKSPACE_SETUP_KEY.MCP_SERVER_DELETE,
    title: id,
    subject: id,
    detail: "Its tools leave every agent of theirs.",
    change: { from: "added", to: "deleted" },
    text: `Delete the MCP server ${id}?`,
  } satisfies Card;
});

const clientCard = Effect.fnUntraced(function* (reach: Reach, id: string, serverUrl: string) {
  const { clients } = yield* mcpClientsRead(reach.userId, serverUrl);
  const client = clients.find((each) => each.clientId === id);

  if (client === undefined) return yield* Effect.fail(NOT_FOUND);

  const name = client.name ?? client.clientId;

  return {
    key: WORKSPACE_SETUP_KEY.MCP_CLIENT_REVOKE,
    title: name,
    subject: client.clientId,
    detail: `It loses its access to ${PRODUCT_NAME} at once.`,
    change: { from: "allowed", to: "revoked" },
    text: `Revoke ${name}'s access?`,
  } satisfies Card;
});

const HAND_OFF = {
  [S.ENVIRONMENT]: {
    key: SETTINGS_SEARCH_ROW.ENVIRONMENT_VARIABLES,
    title: "Add an environment variable",
    text: "Add the variable in Settings, since its value is a secret.",
  },
  [S.MCP_SERVERS]: {
    key: SETTINGS_PAGE.CONNECTED_ACCOUNTS,
    title: "Add an MCP server",
    text: "Add the server in Settings, since its sign-in or key is a secret.",
  },
} as const satisfies Partial<Record<WorkspaceSetupSubject, Card>>;

function serverUrl(): string | undefined {
  const own = origin();

  return own === undefined ? undefined : memberMcpResourceUrl(own);
}

function listed(
  reach: Reach,
  subject: WorkspaceSetupSubject,
  input: SetupInput,
): SetupWork<object> {
  const { userId, workspaceId } = reach;

  switch (subject) {
    case S.MEMBERS:
      return workspaceMembersRead(userId, workspaceId);
    case S.INVITATIONS: {
      const from = origin();

      return from === undefined
        ? Effect.fail(UNAVAILABLE)
        : workspaceInvitationsRead(userId, workspaceId, from);
    }

    case S.INTEGRATIONS:
      return statusesAnswer(integrationAccountSeams(), UNNAMED, userId, false);
    case S.INTEGRATION_TOOLS: {
      const account = input.id === undefined ? undefined : integrationConnectionOf(input.id);

      return account === undefined || input.id === undefined
        ? Effect.fail(NOT_FOUND)
        : Effect.map(
            toolsAnswer(integrationAccountSeams(), TOOLS, userId, {
              provider: account.provider,
              connectionName: input.id,
            }),
            (answer) => ({ connection: input.id, ...answer }),
          );
    }

    case S.SLACK_BOT:
      return readSlackBot(userId, workspaceId);
    case S.SENTRY:
      return readWorkspaceSentry(userId, workspaceId);
    case S.ENVIRONMENT:
      return listWorkspaceEnvironment(undefined, userId, workspaceId);
    case S.MCP_SERVERS:
      return Effect.map(listCustomMcpServersAnswer(userId), ({ servers }) => ({
        servers: servers.map(({ url: _url, ...server }) => server),
      }));
    case S.MCP_CLIENTS: {
      const url = serverUrl();

      return url === undefined ? Effect.fail(UNAVAILABLE) : mcpClientsRead(userId, url);
    }

    case S.REPOSITORIES:
      return Effect.all({
        repositories: listWorkspaceRepositories(userId, workspaceId),
        pinned: Effect.map(readRepositoryPins(userId), ({ pins }) => pins),
      });
    case S.TOKEN_REPOSITORIES:
      return workspaceTokenRepositories(userId, workspaceId);
    case S.WORKSPACE_PHOTO:
      return Effect.fail(NOT_TAKEN);
  }
}

const UNAVAILABLE: HostedRefusal = { error: HOSTED_API_ERROR.UNAVAILABLE };

const NOT_TAKEN: HostedRefusal = { error: HOSTED_API_ERROR.METHOD_NOT_ALLOWED };

const DONE_WORDS = {
  PINNED: "pinned",
  NOT_PINNED: "not pinned",
  GRANTED: "granted to the App",
  NOT_GRANTED: "not granted to the App",
  ADDED: "added to the token",
  NOT_ADDED: "not on the token",
  JOINED: "joined",
  NOT_JOINED: "not joined",
  NO_REPOSITORY: "no repository",
} as const;

interface DoneCard {
  readonly key: WorkspaceSetupKey;
  readonly title: string;
  readonly subject: string;
  readonly from: string;
  readonly to: string;
}

function withDoneCard<A extends object>(work: SetupWork<A>, card: DoneCard): SetupWork<object> {
  const { key, title, subject, from, to } = card;

  return Effect.map(work, (answer) => ({
    ...answer,
    setup: { kind: SETUP_RESULT.DONE, key, title: titled(title), subject, change: { from, to } },
  }));
}

function turned(on: boolean, words: { readonly on: string; readonly off: string }) {
  return on ? { from: words.off, to: words.on } : { from: words.on, to: words.off };
}

const channelChanged = Effect.fnUntraced(function* (
  reach: Reach,
  action: WorkspaceSetupAction,
  id: string,
  repository: string | null | undefined,
) {
  const before = yield* readSlackBot(reach.userId, reach.workspaceId);
  const was = before.channels?.find((each) => each.id === id);

  const after = yield* updateSlackBot(reach.userId, reach.workspaceId, {
    channel: {
      channelId: id,
      ...(action === A.CHANGE ? undefined : { member: action === A.ADD }),
      ...(repository === undefined || action === A.REMOVE ? undefined : { repository }),
    },
  });

  const name = after.channels?.find((each) => each.id === id)?.name ?? was?.name ?? id;

  const change =
    action === A.CHANGE
      ? {
          from: was?.repository ?? DONE_WORDS.NO_REPOSITORY,
          to: repository ?? DONE_WORDS.NO_REPOSITORY,
        }
      : turned(action === A.ADD, { on: DONE_WORDS.JOINED, off: DONE_WORDS.NOT_JOINED });

  return {
    ...after,
    setup: {
      kind: SETUP_RESULT.DONE,
      key: WORKSPACE_SETUP_KEY.SLACK_CHANNEL,
      title: titled(`#${name}`),
      subject: id,
      change,
    },
  };
});

function slackChange(
  reach: Reach,
  action: WorkspaceSetupAction,
  input: SetupInput,
): SetupWork<object> | undefined {
  const { id, repository } = input;

  if (action === A.CHANGE && id === undefined) {
    const update = {
      ...(repository === undefined ? undefined : { defaultRepository: repository }),
      ...(input.checked === undefined ? undefined : { notifications: input.checked }),
    };

    return Object.keys(update).length === 0
      ? undefined
      : updateSlackBot(reach.userId, reach.workspaceId, update);
  }

  if (id === undefined || (action === A.CHANGE && repository === undefined)) return undefined;

  return channelChanged(reach, action, id, repository);
}

function doneAtOnce(
  reach: Reach,
  action: WorkspaceSetupAction,
  input: SetupInput,
): SetupWork<object> | undefined {
  const { userId, workspaceId } = reach;

  switch (input.subject) {
    case S.WORKSPACE_PHOTO:
      return action === A.CHANGE && input.photo !== undefined && isPhoto(input.photo)
        ? workspacePhotoSet(userId, workspaceId, input.photo)
        : undefined;
    case S.INTEGRATIONS: {
      const account = input.id === undefined ? undefined : integrationConnectionOf(input.id);
      const label = Option.getOrUndefined(decodeLabel(input.name));

      return action !== A.CHANGE ||
        account === undefined ||
        input.id === undefined ||
        label === undefined
        ? undefined
        : renameAccount(
            integrationAccountSeams(),
            userId,
            { provider: account.provider, connectionName: input.id },
            label,
          );
    }

    case S.SLACK_BOT:
      return slackChange(reach, action, input);
    case S.REPOSITORIES:
      if (input.id === undefined || !isRepositoryName(input.id)) return undefined;

      if (action === A.CHANGE) {
        return input.checked === undefined
          ? undefined
          : withDoneCard(
              setWorkspaceAppRepository(userId, {
                workspaceId,
                repository: input.id,
                checked: input.checked,
              }),
              {
                key: WORKSPACE_SETUP_KEY.APP_REPOSITORY,
                title: input.id,
                subject: input.id,
                ...turned(input.checked, {
                  on: DONE_WORDS.GRANTED,
                  off: DONE_WORDS.NOT_GRANTED,
                }),
              },
            );
      }

      return withDoneCard(pinRepository(userId, input.id, action === A.ADD), {
        key: WORKSPACE_SETUP_KEY.REPOSITORY_PIN,
        title: input.id,
        subject: input.id,
        ...turned(action === A.ADD, { on: DONE_WORDS.PINNED, off: DONE_WORDS.NOT_PINNED }),
      });
    case S.TOKEN_REPOSITORIES:
      return input.id === undefined || !isRepositoryName(input.id) || action === A.CHANGE
        ? undefined
        : withDoneCard(
            setWorkspaceTokenRepository(userId, {
              workspaceId,
              repository: input.id,
              added: action === A.ADD,
            }),
            {
              key: WORKSPACE_SETUP_KEY.TOKEN_REPOSITORY,
              title: input.id,
              subject: input.id,
              ...turned(action === A.ADD, { on: DONE_WORDS.ADDED, off: DONE_WORDS.NOT_ADDED }),
            },
          );
    default:
      return undefined;
  }
}

function askCard(
  reach: Reach,
  action: WorkspaceSetupAction,
  input: SetupInput,
): SetupWork<Card | string> | undefined {
  const { id } = input;

  switch (input.subject) {
    case S.MEMBERS:
      return action === A.ADD ? undefined : memberCard(reach, input, action === A.REMOVE);
    case S.INVITATIONS: {
      const from = origin();

      if (action === A.CHANGE) return undefined;

      return from === undefined
        ? Effect.fail(UNAVAILABLE)
        : invitationCard(reach, input, action === A.ADD, from);
    }

    default:
      break;
  }

  if (action !== A.REMOVE) return undefined;

  if (id === undefined) return Effect.succeed(SETUP_REFUSAL.NEEDS("id"));

  switch (input.subject) {
    case S.INTEGRATIONS:
      return integrationCard(reach, id);
    case S.SENTRY:
      return sentryCard(reach, id);
    case S.ENVIRONMENT:
      return variableCard(reach, id);
    case S.MCP_SERVERS:
      return serverCard(reach, id);
    case S.MCP_CLIENTS: {
      const url = serverUrl();

      return url === undefined ? Effect.fail(UNAVAILABLE) : clientCard(reach, id, url);
    }

    default:
      return undefined;
  }
}

function handOff(input: SetupInput, action: WorkspaceSetupAction): Card | undefined {
  if (action !== A.ADD) return undefined;

  switch (input.subject) {
    case S.ENVIRONMENT:
      return HAND_OFF[S.ENVIRONMENT];
    case S.MCP_SERVERS:
      return HAND_OFF[S.MCP_SERVERS];
    default:
      return undefined;
  }
}

const isWords = Schema.is(Schema.String);

function answered(call: AgentCall, reach: Reach, input: SetupInput, sandbox: InboxSandboxDoor) {
  const { action } = input;

  if (action === A.LIST) return Effect.map(listed(reach, input.subject, input), accepted);
  const card = handOff(input, action);

  if (card !== undefined) return cardPosted(call, card, sandbox);
  const asked = askCard(reach, action, input);

  if (asked !== undefined) {
    return Effect.flatMap(asked, (made) =>
      isWords(made) ? rejected(made) : cardPosted(call, made, sandbox),
    );
  }

  const done = doneAtOnce(reach, action, input);

  if (done === undefined) return rejected(SETUP_REFUSAL.NOT_TAKEN);

  return Effect.map(done, accepted);
}

export function runWorkspaceSetup(
  call: AgentCall,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
) {
  const read = readInput(input);
  const manager = callerAgent(call.caller);

  if (Result.isFailure(read)) return rejected(SETUP_REFUSAL.UNREADABLE);

  if (manager === undefined) return rejected(SETUP_REFUSAL.NO_MANAGER);
  const reach = { userId: manager.userId, workspaceId: manager.organizationId };

  return answered(call, reach, read.success, sandbox).pipe(
    Effect.catch((refusal) =>
      Effect.succeed(
        refusal instanceof SlackBotUpdateUnconfirmed
          ? agentToolRejected(SETUP_REFUSAL.UNCONFIRMED)
          : refusal.error === HOSTED_API_ERROR.METHOD_NOT_ALLOWED
            ? agentToolRejected(SETUP_REFUSAL.NOT_TAKEN)
            : agentToolRejected(refusalWords(refusal)),
      ),
    ),
  );
}
