import { BROWSER_LIVE } from "@repo/features/browser-live-wire";
import { FUNCTION_DURATION_LIMIT_SECONDS } from "@repo/features/function-duration-limit";
import { LIVE_SOCKET } from "@repo/features/live-wire";
import { SANDBOX_TUNNEL } from "@repo/features/sandbox-tunnel-wire";
import { TERMINAL_RELAY } from "@repo/features/terminal-wire";
import { BASE_SNAPSHOT_BUILD } from "@repo/service/agents/base-snapshot-build-bounds";
import { AGENT_WAKEUP } from "@repo/service/agents/coder-host/agent-wakeup-bounds";
import { TURN_DELIVERY } from "@repo/service/agents/coder-host/turn-delivery-bounds";
import { SANDBOX_RELEASE } from "@repo/service/agents/sandbox-release-bounds";
import { WORKSPACE_MCP_FUNCTION, WORKSPACE_MCP_PATH } from "@repo/service/agents/workspace-mcp/app";
import { AUTOMATION_RUNS } from "@repo/service/automations/automation-run-bounds";
import { SANDBOX_USAGE_CHECK, USAGE_SEND } from "@repo/service/billing/usage-queue-bounds";
import {
  PULL_REQUEST_CHAPTERS_FUNCTION,
  PULL_REQUEST_CHAPTERS_ROUTE_PATHS,
} from "@repo/service/chapters/chapters-function";
import { DUE_CHECK } from "@repo/service/due-checks/due-check-bounds";
import { GITHUB_DELIVERY_READ } from "@repo/service/github/github-delivery-read-bounds";
import {
  MAINTENANCE_RECONCILE,
  MAINTENANCE_RECONCILE_PATH,
  MAINTENANCE_SWEEP,
  MAINTENANCE_SWEEP_PATH,
} from "@repo/service/maintenance/maintenance-bounds";
import { MEMBER_MCP_FUNCTION, MEMBER_MCP_METADATA_ROUTE } from "@repo/service/member-mcp/app";
import { MEMBER_MCP_PATH } from "@repo/service/member-mcp/resource";
import { PAGE_LINK_ROUTE } from "@repo/service/pages/page-links";
import { PREVIEW_LINK } from "@repo/service/previews/preview-links";
import { MANAGER_FACE_PICTURE_PATH } from "@repo/service/slack/manager-face-picture-app";
import { SLACK_INBOUND } from "@repo/service/slack/slack-inbound-bounds";
import { VOICE_CALL_LEASE } from "@repo/service/voice/voice-call-bounds";
import { ORPC_ROUTE_KEY } from "./function-dispatch.js";

const API_PREFIX = "/api/";

function routeKeyOf(path: string): string {
  return path.slice(API_PREFIX.length);
}

const FUNCTION_GROUP = {
  DEFAULT: "default",
  WORKSPACE_MCP: "workspace-mcp",
  MEMBER_MCP: "member-mcp",
  MAINTENANCE_SWEEP: "maintenance-sweep",
  MAINTENANCE_RECONCILE: "maintenance-reconcile",
  PAGE_SANDBOX: "page-sandbox",
  PREVIEW_PROXY: "preview-proxy",
  PULL_REQUEST_CHAPTERS: "pull-request-chapters",
  MANAGER_FACE_PICTURE: "manager-face-picture",
} as const;

type FunctionGroup = (typeof FUNCTION_GROUP)[keyof typeof FUNCTION_GROUP];

export interface FunctionDefinition {
  readonly file: string;
  readonly maxDuration?: number;
  readonly routes: readonly string[];
  readonly dispatches: boolean;
  readonly queueTopic?: string;
}

interface GroupDefinition {
  readonly file: FunctionGroup;
  readonly maxDuration?: number;
  readonly routes: readonly string[];
}

const GROUPS: readonly GroupDefinition[] = [
  {
    file: FUNCTION_GROUP.MAINTENANCE_SWEEP,
    maxDuration: MAINTENANCE_SWEEP.MAX_DURATION_SECONDS,
    routes: [routeKeyOf(MAINTENANCE_SWEEP_PATH)],
  },
  {
    file: FUNCTION_GROUP.MAINTENANCE_RECONCILE,
    maxDuration: MAINTENANCE_RECONCILE.MAX_DURATION_SECONDS,
    routes: [routeKeyOf(MAINTENANCE_RECONCILE_PATH)],
  },
  {
    file: FUNCTION_GROUP.PULL_REQUEST_CHAPTERS,
    maxDuration: PULL_REQUEST_CHAPTERS_FUNCTION.MAX_DURATION_SECONDS,
    routes: PULL_REQUEST_CHAPTERS_ROUTE_PATHS.map(routeKeyOf),
  },
  {
    file: FUNCTION_GROUP.WORKSPACE_MCP,
    maxDuration: WORKSPACE_MCP_FUNCTION.MAX_DURATION_SECONDS,
    routes: [routeKeyOf(WORKSPACE_MCP_PATH)],
  },
  {
    file: FUNCTION_GROUP.MEMBER_MCP,
    maxDuration: MEMBER_MCP_FUNCTION.MAX_DURATION_SECONDS,
    routes: [routeKeyOf(MEMBER_MCP_PATH), routeKeyOf(MEMBER_MCP_METADATA_ROUTE)],
  },
  { file: FUNCTION_GROUP.PAGE_SANDBOX, routes: [routeKeyOf(PAGE_LINK_ROUTE.PATH)] },
  { file: FUNCTION_GROUP.PREVIEW_PROXY, routes: [routeKeyOf(PREVIEW_LINK.PROXY_PATH)] },
  {
    file: FUNCTION_GROUP.MANAGER_FACE_PICTURE,
    routes: [routeKeyOf(MANAGER_FACE_PICTURE_PATH)],
  },
];

const STANDALONE_ROUTES: readonly string[] = [
  TERMINAL_RELAY.PATH,
  SANDBOX_TUNNEL.PATH,
  BROWSER_LIVE.PATH,
  LIVE_SOCKET.PATH,
  PREVIEW_LINK.SOCKET_PATH,
].map(routeKeyOf);

const QUEUE_CONSUMERS: readonly FunctionDefinition[] = [
  {
    file: routeKeyOf(AUTOMATION_RUNS.PATH),
    maxDuration: AUTOMATION_RUNS.MAX_DURATION_SECONDS,
    routes: [routeKeyOf(AUTOMATION_RUNS.PATH)],
    dispatches: false,
    queueTopic: AUTOMATION_RUNS.TOPIC,
  },
  {
    file: routeKeyOf(TURN_DELIVERY.PATH),
    maxDuration: TURN_DELIVERY.MAX_DURATION_SECONDS,
    routes: [routeKeyOf(TURN_DELIVERY.PATH)],
    dispatches: false,
    queueTopic: TURN_DELIVERY.TOPIC,
  },
  {
    file: routeKeyOf(AGENT_WAKEUP.PATH),
    maxDuration: AGENT_WAKEUP.MAX_DURATION_SECONDS,
    routes: [routeKeyOf(AGENT_WAKEUP.PATH)],
    dispatches: false,
    queueTopic: AGENT_WAKEUP.TOPIC,
  },
  {
    file: routeKeyOf(DUE_CHECK.PATH),
    maxDuration: DUE_CHECK.MAX_DURATION_SECONDS,
    routes: [routeKeyOf(DUE_CHECK.PATH)],
    dispatches: false,
    queueTopic: DUE_CHECK.TOPIC,
  },
  {
    file: routeKeyOf(SANDBOX_RELEASE.PATH),
    maxDuration: SANDBOX_RELEASE.MAX_DURATION_SECONDS,
    routes: [routeKeyOf(SANDBOX_RELEASE.PATH)],
    dispatches: false,
    queueTopic: SANDBOX_RELEASE.TOPIC,
  },
  {
    file: routeKeyOf(GITHUB_DELIVERY_READ.PATH),
    maxDuration: GITHUB_DELIVERY_READ.MAX_DURATION_SECONDS,
    routes: [routeKeyOf(GITHUB_DELIVERY_READ.PATH)],
    dispatches: false,
    queueTopic: GITHUB_DELIVERY_READ.TOPIC,
  },
  {
    file: routeKeyOf(SLACK_INBOUND.PATH),
    maxDuration: SLACK_INBOUND.MAX_DURATION_SECONDS,
    routes: [routeKeyOf(SLACK_INBOUND.PATH)],
    dispatches: false,
    queueTopic: SLACK_INBOUND.TOPIC,
  },
  {
    file: routeKeyOf(BASE_SNAPSHOT_BUILD.PATH),
    maxDuration: BASE_SNAPSHOT_BUILD.MAX_DURATION_SECONDS,
    routes: [routeKeyOf(BASE_SNAPSHOT_BUILD.PATH)],
    dispatches: false,
    queueTopic: BASE_SNAPSHOT_BUILD.TOPIC,
  },
  {
    file: routeKeyOf(VOICE_CALL_LEASE.PATH),
    maxDuration: VOICE_CALL_LEASE.MAX_DURATION_SECONDS,
    routes: [routeKeyOf(VOICE_CALL_LEASE.PATH)],
    dispatches: false,
    queueTopic: VOICE_CALL_LEASE.TOPIC,
  },
  {
    file: routeKeyOf(SANDBOX_USAGE_CHECK.PATH),
    maxDuration: SANDBOX_USAGE_CHECK.MAX_DURATION_SECONDS,
    routes: [routeKeyOf(SANDBOX_USAGE_CHECK.PATH)],
    dispatches: false,
    queueTopic: SANDBOX_USAGE_CHECK.TOPIC,
  },
  {
    file: routeKeyOf(USAGE_SEND.PATH),
    maxDuration: USAGE_SEND.MAX_DURATION_SECONDS,
    routes: [routeKeyOf(USAGE_SEND.PATH)],
    dispatches: false,
    queueTopic: USAGE_SEND.TOPIC,
  },
];

export function functionDefinitions(routeKeys: readonly string[]): readonly FunctionDefinition[] {
  if (routeKeys.includes(ORPC_ROUTE_KEY)) {
    throw new Error(`the route key ${ORPC_ROUTE_KEY} is the hosted oRPC route's, not a file's`);
  }

  const claimed = new Set([
    ...GROUPS.flatMap((group) => group.routes),
    ...STANDALONE_ROUTES,
    ...QUEUE_CONSUMERS.flatMap((consumer) => consumer.routes),
  ]);

  const unclaimed = routeKeys.filter((key) => !claimed.has(key));

  const definitions: FunctionDefinition[] = [
    { file: FUNCTION_GROUP.DEFAULT, routes: [...unclaimed, ORPC_ROUTE_KEY], dispatches: true },
    ...GROUPS.map((group) => ({ ...group, dispatches: true })),
    ...STANDALONE_ROUTES.map((route) => ({
      file: route,
      maxDuration: FUNCTION_DURATION_LIMIT_SECONDS,
      routes: [route],
      dispatches: false,
    })),
    ...QUEUE_CONSUMERS,
  ];

  return definitions.sort((left, right) => left.file.localeCompare(right.file));
}
