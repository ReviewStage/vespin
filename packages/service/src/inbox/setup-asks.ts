import { randomUUID } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import type {
  CustomMcpOwner,
  HeldCustomMcpServer,
} from "@repo/database/models/custom-mcp-server-store";
import { storeWriter } from "@repo/database/models/writer";
import { INBOX_REPLY, setupSettleRefusal } from "@repo/features/inbox-wire";
import type { MachineCommandMode } from "@repo/features/machine-command-wire";
import type { ModelProvider } from "@repo/features/models-wire";
import type { ProposalSetupKey } from "@repo/features/setup-proposal-wire";
import type { SandboxRegistry } from "@repo/sandbox";
import { SETTINGS_PAGE } from "@repo/settings";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { agentKeyLink } from "@repo/settings/settings-views";
import { Effect } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { afterResponse } from "../http/after-response.js";
import { hostedStoreOrUnavailable } from "../http/http-effect.js";
import { type OpenSetupAsk, readOpenSetupAsks } from "./inbox-store.js";
import { answeredAsMember } from "./member-answer.js";

const settledAsks = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  key: string,
  workspaceId: string | null,
  subject: string | null = null,
  to: string | null = null,
  settles: (ask: OpenSetupAsk) => boolean = () => true,
) {
  const writer = storeWriter({ tools: CODER_TOOL_SET });

  const open = yield* hostedStoreOrUnavailable(
    readOpenSetupAsks(userId, key, workspaceId, null, subject, to),
  );

  yield* Effect.forEach(
    open.filter(settles),
    ({ itemId, askId }) =>
      Effect.flatMap(memberDb(userId), (db) =>
        answeredAsMember(writer, db, itemId, {
          text: "",
          clientKey: randomUUID(),
          attachments: [],
          answers: { ask: askId, reply: INBOX_REPLY.DONE },
          refusalOf: setupSettleRefusal,
        }),
      ).pipe(
        Effect.catch((refusal) =>
          Effect.logWarning("a setup card was not settled", { refusal: refusal.error }),
        ),
      ),
    { discard: true },
  );
});

export type SetupSettleServices = DatabaseServices | HttpClient.HttpClient | SandboxRegistry;

export function settleSetupAsks(
  userId: string,
  key: string,
  applied?: { readonly subject: string; readonly to: string },
): Effect.Effect<void, never, SetupSettleServices> {
  return afterResponse(
    "a setup card's settling",
    settledAsks(userId, key, null, applied?.subject, applied?.to),
  );
}

export function settleMachineCommandsAsks(
  userId: string,
  machineId: string,
  commandMode: MachineCommandMode,
): Effect.Effect<void, never, SetupSettleServices> {
  return settleSetupAsks(userId, SETTINGS_SEARCH_ROW.MACHINE_COMMANDS, {
    subject: machineId,
    to: commandMode,
  });
}

export function settleWorkspaceSetupAsks(
  userId: string,
  workspaceId: string,
  key: string,
  settles?: (ask: OpenSetupAsk) => boolean,
): Effect.Effect<void, never, SetupSettleServices> {
  return afterResponse(
    "a workspace setup card's settling",
    settledAsks(userId, key, workspaceId, null, null, settles),
  );
}

function sameAddress(proposed: string | null, connected: string): boolean {
  return proposed !== null && URL.parse(proposed)?.href === URL.parse(connected)?.href;
}

export function settleCustomMcpAsks(
  { userId, organizationId }: CustomMcpOwner,
  { name, url }: Pick<HeldCustomMcpServer, "name" | "url">,
): Effect.Effect<void, never, SetupSettleServices> {
  return settleWorkspaceSetupAsks(
    userId,
    organizationId,
    SETTINGS_PAGE.CONNECTED_ACCOUNTS,
    ({ subject, proposedUrl }) =>
      subject === null || subject === name || sameAddress(proposedUrl, url),
  );
}

export function settleProposalAsk(
  userId: string,
  workspaceId: string | undefined,
  key: ProposalSetupKey,
  subject: string | undefined,
): Effect.Effect<void, never, SetupSettleServices> {
  return subject === undefined
    ? Effect.void
    : afterResponse(
        "a proposal card's settling",
        settledAsks(userId, key, workspaceId ?? null, subject),
      );
}

export function settleProviderKeyAsks(
  userId: string,
  workspaceId: string,
  provider: ModelProvider,
): Effect.Effect<void, never, SetupSettleServices> {
  const { section } = agentKeyLink(provider);

  return section === undefined
    ? Effect.void
    : settleWorkspaceSetupAsks(userId, workspaceId, section);
}
