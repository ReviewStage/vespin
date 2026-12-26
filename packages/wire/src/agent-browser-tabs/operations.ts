import { Schema as EffectSchema } from "effect";
import { AGENTS_PATH } from "../agents/paths.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { CLI_INPUT } from "../operation/cli-input.js";
import { exactBodyInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, OPERATION_STRUCTURE, query } from "../operation/operation.js";
import { TASK_PATH } from "../tasks/paths.js";
import {
  agentBrowserTabAddressRequestSchema,
  agentBrowserTabAnswerSchema,
  agentBrowserTabOpenRequestSchema,
  agentBrowserTabsAnswerSchema,
} from "./agent-browser-tab-wire.js";

const TABS_PATH = `${TASK_PATH}/browser-tabs` as const;

const DRIVER_PATH = `${TABS_PATH}/{tab}/driver` as const;

const AGENT_TABS_PATH = `${AGENTS_PATH}/{id}/browser-tabs` as const;

const AGENT_DRIVER_PATH = `${AGENT_TABS_PATH}/{tab}/driver` as const;

const OPEN_BODY_BYTES = 2_048 * 6 + 1_024;

const OPEN_REFUSALS = [
  HOSTED_API_ERROR.NOT_FOUND,
  HOSTED_API_ERROR.NOT_PERMITTED,
  HOSTED_API_ERROR.AGENT_NOT_READY,
  HOSTED_API_ERROR.AGENT_RETIRED,
  HOSTED_API_ERROR.UPSTREAM_ERROR,
] as const;

const holderParamsSchema = EffectSchema.Struct({ id: EffectSchema.String });

const tabParamsSchema = EffectSchema.Struct({ id: EffectSchema.String, tab: EffectSchema.String });

const SINCE = 36;

export const agentBrowserTabOperations = [
  query({
    name: "agentBrowserTabs.list",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: TABS_PATH,
    input: holderParamsSchema,
    output: agentBrowserTabsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "agentBrowserTabs.agentList",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: AGENT_TABS_PATH,
    input: holderParamsSchema,
    output: agentBrowserTabsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      cli: {
        command: ["agent", "tabs"],
        description:
          "List the tabs open in an agent's cloud browser, and open, take over, or hand one back",
        flagByInput: {
          id: CLI_INPUT.AGENT,
        },
      },
    },
  }),
  mutation({
    name: "agentBrowserTabs.agentOpen",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: AGENT_TABS_PATH,
    input: exactBodyInput(holderParamsSchema, agentBrowserTabAddressRequestSchema),
    output: agentBrowserTabAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: OPEN_BODY_BYTES,
    refuses: OPEN_REFUSALS,
    expose: {
      cli: {
        command: ["agent", "tabs", "open"],
        description:
          "Open a tab in an agent's cloud browser, taken over for you until you hand it back",
        flagByInput: {
          "params.id": CLI_INPUT.AGENT,
          "body.address": { name: "address", description: "The http or https address to open" },
        },
      },
    },
  }),
  mutation({
    name: "agentBrowserTabs.open",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: TABS_PATH,
    input: exactBodyInput(holderParamsSchema, agentBrowserTabOpenRequestSchema),
    output: agentBrowserTabAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: OPEN_BODY_BYTES,
    refuses: OPEN_REFUSALS,
  }),
  mutation({
    name: "agentBrowserTabs.agentTakeOver",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: AGENT_DRIVER_PATH,
    input: tabParamsSchema,
    output: agentBrowserTabAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
    expose: {
      cli: {
        command: ["agent", "tabs", "take"],
        description:
          "Take over a tab in an agent's cloud browser so the agent leaves it alone, or renew your takeover; it lapses a minute after",
        flagByInput: {
          id: CLI_INPUT.AGENT,
          tab: { name: "tab", description: "The tab's id, as `vespin agent tabs <id>` lists it" },
        },
      },
    },
  }),
  mutation({
    name: "agentBrowserTabs.agentHandBack",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: AGENT_DRIVER_PATH,
    input: tabParamsSchema,
    output: agentBrowserTabAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      cli: {
        command: ["agent", "tabs", "hand-back"],
        description: "Hand a tab you drive in an agent's cloud browser back to the agent",
        flagByInput: {
          id: CLI_INPUT.AGENT,
          tab: { name: "tab", description: "The tab's id, as `vespin agent tabs <id>` lists it" },
        },
      },
    },
  }),
  mutation({
    name: "agentBrowserTabs.takeOver",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: DRIVER_PATH,
    input: tabParamsSchema,
    output: agentBrowserTabAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "agentBrowserTabs.handBack",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: DRIVER_PATH,
    input: tabParamsSchema,
    output: agentBrowserTabAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
] as const;
