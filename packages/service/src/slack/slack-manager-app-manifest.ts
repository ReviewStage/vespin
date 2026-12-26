import { MANAGER_ROLE, type ManagerRole } from "@repo/features/agent-wire";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  SLACK_MANAGER_HANDLE_MAX_CHARS,
  slackHandleClashingChannel,
} from "@repo/features/slack-manager-app-wire";
import type { SLACK_BOT_SCOPES } from "./slack-app.js";
import { slackShownName } from "./slack-sender.js";

const UNTITLED_MANAGER = "Manager";

const FALLBACK_HANDLE_SUFFIX = " Manager";

const CHIEF_OF_STAFF_TITLE = "Chief of Staff";

const SLACK_MANIFEST_LIMIT = {
  DESCRIPTION: 140,
  AGENT_DESCRIPTION: 300,
} as const;

const SLACK_MANAGER_PATH_PREFIX = "/api/slack/managers";

const SLACK_MANAGER_PATH_LEAF = {
  EVENTS: "events",
  INTERACTIVITY: "interactivity",
  OAUTH: "oauth",
} as const;

type SlackManagerPathLeaf = (typeof SLACK_MANAGER_PATH_LEAF)[keyof typeof SLACK_MANAGER_PATH_LEAF];

type SlackManagerBotScope = (typeof SLACK_BOT_SCOPES)[number] | "chat:write.customize";

export const SLACK_MANAGER_BOT_SCOPES = [
  "app_mentions:read",
  "assistant:write",
  "channels:history",
  "channels:join",
  "channels:read",
  "chat:write",
  "chat:write.customize",
  "files:read",
  "files:write",
  "groups:history",
  "groups:read",
  "im:history",
  "im:write",
  "reactions:read",
  "reactions:write",
  "usergroups:read",
  "users:read",
  "users:read.email",
] as const satisfies readonly SlackManagerBotScope[];

const SLACK_MANAGER_BOT_EVENT = {
  APP_MENTION: "app_mention",
  MESSAGE_IM: "message.im",
  MESSAGE_CHANNELS: "message.channels",
  MESSAGE_GROUPS: "message.groups",
  REACTION_ADDED: "reaction_added",
  REACTION_REMOVED: "reaction_removed",
  APP_UNINSTALLED: "app_uninstalled",
  TOKENS_REVOKED: "tokens_revoked",
} as const;

type SlackManagerBotEvent = (typeof SLACK_MANAGER_BOT_EVENT)[keyof typeof SLACK_MANAGER_BOT_EVENT];

export interface SlackManagerAppManifestInput {
  readonly agentId: string;
  readonly title: string;
  readonly handle: string | null;
  readonly memberNames: readonly string[];
  readonly creatorName: string | undefined;
  readonly pageLink: string;
  readonly origin: string;
}

export interface SlackManagerAppManifest {
  readonly display_information: {
    readonly name: string;
    readonly description: string;
  };
  readonly features: {
    readonly bot_user: {
      readonly display_name: string;
      readonly always_online: boolean;
    };
    readonly agent_view: {
      readonly agent_description: string;
    };
    readonly app_home: {
      readonly home_tab_enabled: boolean;
      readonly messages_tab_enabled: boolean;
      readonly messages_tab_read_only_enabled: boolean;
    };
  };
  readonly oauth_config: {
    readonly redirect_urls: readonly string[];
    readonly scopes: {
      readonly bot: readonly SlackManagerBotScope[];
    };
  };
  readonly settings: {
    readonly event_subscriptions: {
      readonly request_url: string;
      readonly bot_events: readonly SlackManagerBotEvent[];
    };
    readonly interactivity: {
      readonly is_enabled: boolean;
      readonly request_url: string;
    };
    readonly org_deploy_enabled: boolean;
  };
}

function slackManagerPath(agentId: string, leaf: SlackManagerPathLeaf): string {
  return `${SLACK_MANAGER_PATH_PREFIX}/${encodeURIComponent(agentId)}/${leaf}`;
}

/** @public */
export function slackManagerEventsPath(agentId: string): string {
  return slackManagerPath(agentId, SLACK_MANAGER_PATH_LEAF.EVENTS);
}

/** @public */
export function slackManagerInteractivityPath(agentId: string): string {
  return slackManagerPath(agentId, SLACK_MANAGER_PATH_LEAF.INTERACTIVITY);
}

export function slackManagerOAuthPath(agentId: string): string {
  return slackManagerPath(agentId, SLACK_MANAGER_PATH_LEAF.OAUTH);
}

interface SlackManagerNamed {
  readonly title: string | null;
  readonly userId: string;
  readonly managerRole?: ManagerRole | null | undefined;
}

interface SlackManagerMember {
  readonly userId: string;
  readonly name: string;
}

function firstNameOf(name: string): string {
  return name.trim().split(/\s+/u)[0] ?? "";
}

export function slackManagerTitle(
  manager: SlackManagerNamed,
  members: readonly SlackManagerMember[],
): string {
  const title = manager.title?.trim() || UNTITLED_MANAGER;

  if (manager.managerRole !== MANAGER_ROLE.CHIEF_OF_STAFF) return title;
  const served = members.find((member) => member.userId === manager.userId);

  if (served === undefined || served.name.trim() === "") return title;
  const firstName = firstNameOf(served.name);

  const shared = members.some(
    (member) => member.userId !== served.userId && firstNameOf(member.name) === firstName,
  );

  return `${shared ? served.name.trim() : firstName}'s ${CHIEF_OF_STAFF_TITLE}`;
}

function slackManagerBotName(title: string, memberNames: readonly string[]): string {
  return slackShownName(title.trim(), memberNames, SLACK_MANAGER_HANDLE_MAX_CHARS);
}

export function slackManagerShownHandle(
  handle: string | null,
  title: string,
  memberNames: readonly string[],
): string {
  return handle ?? slackManagerBotName(title.trim(), memberNames);
}

function slackManagerFallbackHandle(title: string): string {
  const room = SLACK_MANAGER_HANDLE_MAX_CHARS - FALLBACK_HANDLE_SUFFIX.length;

  return `${title.trim().slice(0, room).trimEnd()}${FALLBACK_HANDLE_SUFFIX}`;
}

export function slackManagerDefaultHandle(
  title: string,
  memberNames: readonly string[],
  channelNames: readonly string[],
): string {
  const name = slackManagerBotName(title, memberNames);
  const memberTaken = name !== slackManagerBotName(title, []);
  const channelTaken = slackHandleClashingChannel(name, channelNames) !== undefined;

  return memberTaken || channelTaken ? slackManagerFallbackHandle(title) : name;
}

function slackManagerDescription(
  creatorName: string | undefined,
  pageLink: string,
  limit: number,
): string {
  const creator = creatorName?.trim();
  const words = `${PRODUCT_NAME} Manager${creator ? ` created by ${creator}` : ""}`;
  const whole = `${words}. ${pageLink}`;

  if (whole.length <= limit) return whole;
  const ending = `. ${LINK_ORIGIN}`;

  return `${words.slice(0, limit - ending.length).trimEnd()}${ending}`;
}

export function slackManagerAppManifest(
  input: SlackManagerAppManifestInput,
): SlackManagerAppManifest {
  const title = input.title.trim();
  const name = slackManagerShownHandle(input.handle, title, input.memberNames);
  const { creatorName, pageLink } = input;

  return {
    display_information: {
      name,
      description: slackManagerDescription(creatorName, pageLink, SLACK_MANIFEST_LIMIT.DESCRIPTION),
    },
    features: {
      bot_user: {
        display_name: name,
        always_online: true,
      },
      agent_view: {
        agent_description: slackManagerDescription(
          creatorName,
          pageLink,
          SLACK_MANIFEST_LIMIT.AGENT_DESCRIPTION,
        ),
      },
      app_home: {
        home_tab_enabled: false,
        messages_tab_enabled: true,
        messages_tab_read_only_enabled: false,
      },
    },
    oauth_config: {
      redirect_urls: [`${input.origin}${slackManagerOAuthPath(input.agentId)}`],
      scopes: { bot: SLACK_MANAGER_BOT_SCOPES },
    },
    settings: {
      event_subscriptions: {
        request_url: `${input.origin}${slackManagerEventsPath(input.agentId)}`,
        bot_events: Object.values(SLACK_MANAGER_BOT_EVENT),
      },
      interactivity: {
        is_enabled: true,
        request_url: `${input.origin}${slackManagerInteractivityPath(input.agentId)}`,
      },
      org_deploy_enabled: false,
    },
  };
}
