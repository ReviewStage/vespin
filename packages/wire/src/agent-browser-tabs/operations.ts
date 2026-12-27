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
      memberTool: {
        name: "list_agent_browser_tabs",
        description:
          "List the tabs open in the cloud browser of a coding agent the member can see, by its id, the oldest first, as the agent's Browser tab lists them: each by its id, address, and title, who opened it, the agent or a member, and who drives it, the agent, you (the member), or another member, with when that member's takeover lapses.",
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
      memberTool: {
        name: "open_agent_browser_tab",
        description:
          "Open a tab at an http or https address in the cloud browser of a coding agent the member can see and controls, by its id, as the member's Browser tab opens one, such as a sign-in page the member should finish for the agent; a stopped sandbox is resumed for it. The tab is taken over for the member at once, so the agent does not act on it until it is handed back with hand_back_agent_browser_tab. A takeover stands for 60 seconds past the member's last take, which take_over_agent_browser_tab moves on when called again, and the tab goes back to the agent once it lapses.",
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
      memberTool: {
        name: "take_over_agent_browser_tab",
        description:
          "Take over a tab in the cloud browser of a coding agent the member controls, by the agent's id and the tab's, as the member's Browser tab's Take over does, so the agent does not act on it, or move the member's own takeover on. A takeover stands for 60 seconds past the member's last take, which take_over_agent_browser_tab moves on when called again, and the tab goes back to the agent once it lapses. A tab another member drives is left to them and answered with them as its driver.",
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
      memberTool: {
        name: "hand_back_agent_browser_tab",
        description:
          "Hand a tab the member drives in a coding agent's cloud browser back to the agent, by the agent's id and the tab's, as the member's Browser tab's Hand back does, so the agent may act on it again. A tab the member does not drive is left as it stands.",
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
