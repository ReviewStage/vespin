import { randomUUID } from "node:crypto";
import type { AccountDatabase, MemberDatabase } from "@repo/database/core/scoped-db";
import { runningTurnIds } from "@repo/database/models/abandoned-turns";
import { readReachedAgent } from "@repo/database/models/agent-store";
import {
  allowedAppsOf,
  changeMachine,
  devicesSeenSince,
  removeMachine,
} from "@repo/database/models/device-store";
import {
  approveHostPairing,
  denyHostPairing,
  HOST_PAIRING_GUESS,
  type HostPairingGuessed,
  readHostPairing,
} from "@repo/database/models/host-pairing-store";
import { hostAgentConversations, hostsOf, removeHost } from "@repo/database/models/host-store";
import { answerMachineAsk } from "@repo/database/models/machine-command-ask-store";
import { storeWriter } from "@repo/database/models/writer";
import type { MachineChangeParams } from "@repo/features/agent-view";
import { HOST_WIRE, hostUserCodeOf, hostVersionMeets } from "@repo/features/host-wire";
import {
  lateAllowedWords,
  MACHINE_ASK_DECISION,
  type MachineAskSubject,
} from "@repo/features/machine-ask-wire";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { MESSAGE_CHANNEL } from "@repo/wire";
import { Clock, Effect, Option } from "effect";
import { HOST_VERSION } from "../auth/device-secret.js";
import {
  recordServerEvent,
  SERVER_EVENT,
  SERVER_HOST_PAIRING_ACTION,
} from "../events/server-events.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  hostPairingHeld,
  type UserIdResolver,
} from "../http/http-effect.js";
import { logStoreFailureAmong } from "../http/store-failure.js";
import { settleMachineCommandsAsks, settleSetupAsks } from "../inbox/setup-asks.js";
import { RATE_LIMIT_SCOPE, rateLimitRejected } from "../observability/rejections.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { steerMemberWords } from "./coder-host/steer.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";
import { settleLostHostTurns } from "./lost-host-turns.js";
import { macAppIconFor } from "./mac-app-icon.js";

export interface HostsProcedureSeams {
  resolveUserId: UserIdResolver;
}

const DONE = { done: true } as const;

export function installScriptUrlOf(request: Request): string {
  return new URL(HOST_WIRE.INSTALL_SCRIPT_PATH, new URL(request.url).origin).href;
}

const endedHostAgents = (db: AccountDatabase, deviceId: string) =>
  Effect.gen(function* () {
    const conversations = yield* hostAgentConversations(db, deviceId);

    const lost = yield* Effect.forEach(conversations, (conversationId) =>
      Effect.map(runningTurnIds(conversationId), (ids) => ({
        conversationId,
        runningTurnIds: ids,
      })),
    );

    yield* settleLostHostTurns(lost);
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning("a removed host's agents' turns were not settled", failure),
    ),
  );

export const removeAccountHost = (db: AccountDatabase, id: string) =>
  Effect.gen(function* () {
    const removed = yield* hostedStoreOrUnavailable(removeHost(db, id));

    if (removed === undefined) return undefined;
    yield* endedHostAgents(db, id);
    yield* recordServerEvent(
      SERVER_EVENT.HOST_PAIRING_CHANGE,
      { userId: db.userId },
      { action: SERVER_HOST_PAIRING_ACTION.REMOVE },
    );

    return removed;
  });

const writer = storeWriter({ tools: CODER_TOOL_SET });

const toldToTryAgain = (
  db: MemberDatabase,
  askId: string,
  late: { readonly agentId?: string; readonly subject: MachineAskSubject },
) =>
  Effect.gen(function* () {
    if (late.agentId === undefined) return;
    const agent = Option.getOrUndefined(yield* readReachedAgent(db, late.agentId));

    if (agent === undefined) return;

    yield* steerMemberWords(writer, db.userId, agent, {
      text: lateAllowedWords(late.subject),
      clientKey: askId,
      metadata: { channel: MESSAGE_CHANNEL.TYPED, app_words: true },
    });
  }).pipe(Effect.tapError(logStoreFailureAmong), Effect.ignore);

function machineSetupKeys(change: Omit<MachineChangeParams, "id">): readonly string[] {
  return [
    ...(change.makeDefault === true ? [SETTINGS_SEARCH_ROW.MACHINE_DEFAULT] : []),
    ...(change.computerUse === undefined && change.removeApp === undefined
      ? []
      : [SETTINGS_SEARCH_ROW.MACHINE_APPS]),
  ];
}

const removedOrNotFound = (txid: string | undefined) =>
  txid === undefined ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.succeed({ ...DONE, txid });

const codeOf = (typed: string) => {
  const code = hostUserCodeOf(typed);

  return code === undefined ? Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST) : Effect.succeed(code);
};

const foundOrRefused = <A>(guessed: HostPairingGuessed<A>) => {
  switch (guessed.guess) {
    case HOST_PAIRING_GUESS.FOUND:
      return Effect.succeed(guessed.found);
    case HOST_PAIRING_GUESS.MISSED:
      return Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    case HOST_PAIRING_GUESS.HELD:
      return Effect.andThen(
        rateLimitRejected(RATE_LIMIT_SCOPE.HOST_PAIRING),
        Effect.fail(hostPairingHeld(guessed.heldUntil.getTime())),
      );
  }
};

export function hostsProcedures(seams: HostsProcedureSeams) {
  const hosts = hosted.hosts.use(accountMiddleware(seams.resolveUserId));

  return {
    list: hosts.list.effect(function* ({ context }) {
      const rows = yield* hostedStoreOrUnavailable(hostsOf(context.db));

      return {
        hosts: rows.map((row) => ({
          id: row.id,
          name: row.name,
          platform: row.platform,
          seenAt: row.lastSeenAt.getTime(),
          version: row.version,
          upgradeNeeded: row.version === null || !hostVersionMeets(row.version, HOST_VERSION.FLOOR),
          ...(row.setup === null ? undefined : { setup: row.setup }),
          ...(row.setupFailure === null ? undefined : { setupFailure: row.setupFailure }),
          ...(row.update === null ? undefined : { update: row.update }),
          ...(row.updateFailure === null ? undefined : { updateFailure: row.updateFailure }),
          ...(row.machineId === null ? undefined : { machineId: row.machineId }),
          ...(row.model === null ? undefined : { model: row.model }),
          calledIn: row.home !== null,
        })),
        installScriptUrl: installScriptUrlOf(context.request),
      };
    }),
    presence: hosts.presence.effect(function* ({ context }) {
      const owned = yield* hostedStoreOrUnavailable(devicesSeenSince(context.db, new Date(0)));
      const now = yield* Clock.currentTimeMillis;

      return {
        devices: owned.map((row) => ({
          deviceId: row.id,
          ageMs: Math.max(0, now - row.lastSeenAt.getTime()),
        })),
      };
    }),
    allowedApps: hosts.allowedApps.effect(function* ({ context }) {
      return { machines: yield* hostedStoreOrUnavailable(allowedAppsOf(context.db)) };
    }),
    appIcon: hosts.appIcon.effect(function* ({ context, input }) {
      return yield* hostedStoreOrUnavailable(macAppIconFor(context.userId, input.app));
    }),
    remove: hosts.remove.effect(function* ({ context, input }) {
      return yield* removedOrNotFound(yield* removeAccountHost(context.db, input.id));
    }),
    changeMachine: hosts.changeMachine.effect(function* ({ context, input }) {
      const { id, ...change } = input;

      const changed = yield* removedOrNotFound(
        yield* hostedStoreOrUnavailable(changeMachine(context.db, id, change)),
      );

      yield* Effect.forEach(
        machineSetupKeys(change),
        (key) => settleSetupAsks(context.userId, key),
        { discard: true },
      );

      if (change.commandMode !== undefined) {
        yield* settleMachineCommandsAsks(context.userId, id, change.commandMode);
      }

      return changed;
    }),
    answerMachineAsk: hosts.answerMachineAsk.effect(function* ({ context, input }) {
      const standing = yield* hostedStoreOrUnavailable(answerMachineAsk(context.db, input));

      if (standing === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      const { answer, txid, late } = standing;

      if (late !== undefined && answer.decision !== MACHINE_ASK_DECISION.DENY) {
        yield* toldToTryAgain(context.db, input.id, late);
      }

      return txid === undefined ? answer : { ...answer, txid };
    }),
    removeMachine: hosts.removeMachine.effect(function* ({ context, input }) {
      const host = yield* removeAccountHost(context.db, input.id);

      if (host !== undefined) return { ...DONE, txid: host };

      return yield* removedOrNotFound(
        yield* hostedStoreOrUnavailable(removeMachine(context.db, input.id)),
      );
    }),
    readPairing: hosts.readPairing.effect(function* ({ context, input }) {
      const code = yield* codeOf(input.code);

      const pending = yield* foundOrRefused(
        yield* hostedStoreOrUnavailable(readHostPairing(context.db, code)),
      );

      return { ...pending, expiresAt: pending.expiresAt.getTime() };
    }),
    approvePairing: hosts.approvePairing.effect(function* ({ context, input }) {
      const code = yield* codeOf(input.code);

      const deviceId = yield* foundOrRefused(
        yield* hostedStoreOrUnavailable(approveHostPairing(context.db, code, randomUUID())),
      );

      yield* recordServerEvent(
        SERVER_EVENT.HOST_PAIRING_CHANGE,
        { userId: context.userId },
        { action: SERVER_HOST_PAIRING_ACTION.APPROVE },
      );

      return { deviceId };
    }),
    denyPairing: hosts.denyPairing.effect(function* ({ context, input }) {
      const code = yield* codeOf(input.code);
      yield* foundOrRefused(yield* hostedStoreOrUnavailable(denyHostPairing(context.db, code)));
      yield* recordServerEvent(
        SERVER_EVENT.HOST_PAIRING_CHANGE,
        { userId: context.userId },
        { action: SERVER_HOST_PAIRING_ACTION.DENY },
      );

      return DONE;
    }),
  };
}
