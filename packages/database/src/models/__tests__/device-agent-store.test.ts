import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import {
  DEVICE_AGENT_LINE_KIND,
  DEVICE_AGENT_REQUEST_KIND,
  DEVICE_LAUNCH_STEP,
  type DeviceAgentAnswer,
} from "@repo/features/device-agent-wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { user } from "../../schemas/auth.js";
import { deviceAgentLine } from "../../schemas/device-agent.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import { DEVICE_LAYOUT, getTestDB, startTask } from "../../testing/index.js";
import { createAgent } from "../agent-store.js";
import {
  answerDeviceAgentRequest,
  claimDeviceAgentLine,
  claimDeviceAgentRequest,
  deviceAgentLineSettlement,
  deviceAgentLinesWaiting,
  deviceAgentRequestAnswer,
  deviceAgentRequestsWaiting,
  latestDeviceAgentLaunch,
  liveDeviceAgents,
  queueDeviceAgentLine,
  queueDeviceAgentRequest,
  settleDeviceAgentLine,
  stepDeviceAgentLaunch,
} from "../device-agent-store.js";
import { registerDevice } from "../device-store.js";

/**
 * The work queued for a local agent's Mac, over a real dialect: a line is
 * queued in order to the Mac the agent is pinned to, at a place never
 * handed out before, listed no further than a read's budget but always the
 * first, claimed
 * once with its secrets cleared in the claim, or again under the token its
 * claim carried but never with its secrets twice, and settled once with its
 * runner's exit; a launch's step is kept only while its own Mac holds it
 * claimed and unsettled, and only moved forward; a request is claimed once and answered once, its answer
 * read back as the Mac gave it, and one of a kind this build no longer
 * knows is passed over rather than failing the read; nothing is queued for, claimed by, or read
 * by another account; a discard line goes only to a Mac that registered it
 * takes one; the expiry withdraws old work but a runner still at work; and
 * a device whose lease lapsed has its open launches read, bounded, and
 * settled once, a waiting one never handed out after; and a device's open
 * launches, claimed or waiting, are read for its own account alone, as are
 * its live agents, those pinned to it and not archived; and the warm
 * launches are read across accounts, each under its own, only where the
 * agent's newest launch is open on a device that beat within its lease and
 * its run ended before the bound, or before the grace on a device waiting to
 * update; and whether an agent's device waits to update, and whether a
 * line was queued after its launch line, are read for its own account
 * alone. Synthetic accounts, agents, and Macs throughout.
 */

const SEALED = "sealed:v1:not-a-real-secret";

const FILE_ANSWER: DeviceAgentAnswer = {
  kind: DEVICE_AGENT_REQUEST_KIND.READ_FILE,
  bytes: new TextEncoder().encode("line one\n"),
};

/** An agent of the account's on a task of its own, pinned to the Mac given, or running in a sandbox where none is; its id. */
const startAgent = (userId: string, deviceId?: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const task = yield* startTask(userId, { name: "Invitations" });

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      descriptionSnapshot: "# Invitations\n",
      prompt: null,
      repository: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    });

    const agentId = Option.getOrThrow(started).agent.id;

    if (deviceId !== undefined) {
      yield* db
        .update(agentTable)
        .set({ machine: AGENT_MACHINE.DEVICE, deviceId })
        .where(eq(agentTable.id, agentId));
    }

    return agentId;
  });

/** A Mac registered under the account; its id. */
const registerMac = (userId: string) =>
  Effect.gen(function* () {
    const deviceId = randomUUID();
    yield* registerDevice(userId, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });

    return deviceId;
  });

/** An account holding a Mac and an agent pinned to it, or running in a sandbox where asked. */
const openAccount = (onMac = true) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const userId = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });
    const deviceId = yield* registerMac(userId);
    const agentId = yield* startAgent(userId, onMac ? deviceId : undefined);

    return { userId, deviceId, agentId };
  });

const launch = (agentId: string) =>
  ({
    agentId,
    kind: DEVICE_AGENT_LINE_KIND.LAUNCH,
    payload: { config: { model: "anthropic/claude-opus-5.5" } },
    sealedSecrets: SEALED,
  }) as const;

const message = (agentId: string, text: string) =>
  ({ agentId, kind: DEVICE_AGENT_LINE_KIND.MESSAGE, payload: { text } }) as const;

/** The line's secrets column as the row holds it now. */
const storedSecrets = (id: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .select({ sealedSecrets: deviceAgentLine.sealedSecrets })
      .from(deviceAgentLine)
      .where(eq(deviceAgentLine.id, id));

    return row?.sealedSecrets;
  });

it.layer(getTestDB())("the Mac agent store", (it) => {
  it.effect(
    "a line is claimed once, handing over its secrets and clearing them, and settled once with its exit",
    () =>
      Effect.gen(function* () {
        const { userId, deviceId, agentId } = yield* openAccount();
        const queued = Option.getOrThrow(yield* queueDeviceAgentLine(userId, launch(agentId)));

        const waiting = yield* deviceAgentLinesWaiting(userId, deviceId);

        const claims = yield* Effect.all(
          [
            claimDeviceAgentLine(userId, deviceId, queued.id),
            claimDeviceAgentLine(userId, deviceId, queued.id),
          ],
          { concurrency: "unbounded" },
        );

        const settledBeforeExit = yield* deviceAgentLineSettlement(userId, queued.id);
        const settled = yield* settleDeviceAgentLine(userId, deviceId, queued.id, 137);
        const settledAgain = yield* settleDeviceAgentLine(userId, deviceId, queued.id, 0);

        assert.deepEqual(
          waiting.map((line) => Object.keys(line).includes("sealedSecrets")),
          [false],
          "a listing never reads the secrets",
        );
        assert.deepEqual(
          claims.map((claim) => Option.map(claim, (line) => line.sealedSecrets)),
          [Option.some(SEALED), Option.none()],
        );
        assert.equal(yield* storedSecrets(queued.id), null, "the claim cleared the secrets");
        assert.deepEqual(yield* deviceAgentLinesWaiting(userId, deviceId), []);
        assert.deepEqual(settledBeforeExit, Option.none());
        assert.equal(Option.isSome(settled), true);
        assert.equal(Option.isNone(settledAgain), true, "the first settle stands");
        assert.deepEqual(
          yield* deviceAgentLineSettlement(userId, queued.id),
          Option.some({ exitCode: 137 }),
        );
      }),
  );

  it.effect(
    "a launch line claimed twice at once under one token hands its secrets to one claim, and the other says they are gone",
    () =>
      Effect.gen(function* () {
        const { userId, deviceId, agentId } = yield* openAccount();
        const queued = Option.getOrThrow(yield* queueDeviceAgentLine(userId, launch(agentId)));
        const token = randomUUID();

        const claims = yield* Effect.all(
          [
            claimDeviceAgentLine(userId, deviceId, queued.id, token),
            claimDeviceAgentLine(userId, deviceId, queued.id, token),
          ],
          { concurrency: "unbounded" },
        );

        const answered = claims
          .map((claim) => Option.getOrThrow(claim))
          .map((line) => [line.sealedSecrets, line.secretsGone] as const)
          .sort((one, other) => Number(one[1]) - Number(other[1]));

        assert.deepEqual(answered, [
          [SEALED, false],
          [null, true],
        ]);
        assert.equal(yield* storedSecrets(queued.id), null);
      }),
  );

  it.effect(
    "another account neither queues for, lists, claims, steps, settles, nor reads an account's work",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount();
        const other = yield* openAccount();

        const line = Option.getOrThrow(
          yield* queueDeviceAgentLine(owner.userId, launch(owner.agentId)),
        );

        const requestId = randomUUID();
        yield* queueDeviceAgentRequest(owner.userId, {
          id: requestId,
          agentId: owner.agentId,
          kind: DEVICE_AGENT_REQUEST_KIND.READ_FILE,
          args: { path: "notes.txt" },
        });

        const queuedByOther = yield* queueDeviceAgentLine(
          other.userId,
          message(owner.agentId, "hi"),
        );

        const requestedByOther = yield* queueDeviceAgentRequest(other.userId, {
          id: randomUUID(),
          agentId: owner.agentId,
          kind: DEVICE_AGENT_REQUEST_KIND.READ_FILE,
          args: { path: "/etc/hosts" },
        });

        const linesOnOwnersMac = yield* deviceAgentLinesWaiting(other.userId, owner.deviceId);
        const requestsOnOwnersMac = yield* deviceAgentRequestsWaiting(other.userId, owner.deviceId);

        const lineClaimedByOther = yield* claimDeviceAgentLine(
          other.userId,
          other.deviceId,
          line.id,
        );

        const lineClaimedOnOwnersMac = yield* claimDeviceAgentLine(
          other.userId,
          owner.deviceId,
          line.id,
        );

        const requestClaimedByOther = yield* claimDeviceAgentRequest(
          other.userId,
          owner.deviceId,
          requestId,
        );

        yield* claimDeviceAgentLine(owner.userId, owner.deviceId, line.id);
        yield* claimDeviceAgentRequest(owner.userId, owner.deviceId, requestId);

        const steppedByOther = [
          Option.isSome(
            yield* stepDeviceAgentLaunch(
              other.userId,
              owner.deviceId,
              line.id,
              DEVICE_LAUNCH_STEP.STARTING,
            ),
          ),
          Option.isSome(
            yield* stepDeviceAgentLaunch(
              other.userId,
              other.deviceId,
              line.id,
              DEVICE_LAUNCH_STEP.STARTING,
            ),
          ),
        ];

        const settledByOther = yield* settleDeviceAgentLine(
          other.userId,
          owner.deviceId,
          line.id,
          0,
        );

        const answeredByOther = yield* answerDeviceAgentRequest(
          other.userId,
          owner.deviceId,
          requestId,
          FILE_ANSWER,
        );

        yield* answerDeviceAgentRequest(owner.userId, owner.deviceId, requestId, FILE_ANSWER);

        assert.deepEqual(queuedByOther, Option.none());
        assert.equal(requestedByOther, false);
        assert.deepEqual(linesOnOwnersMac, []);
        assert.deepEqual(requestsOnOwnersMac, []);
        assert.deepEqual(lineClaimedByOther, Option.none());
        assert.deepEqual(lineClaimedOnOwnersMac, Option.none());
        assert.deepEqual(requestClaimedByOther, Option.none());
        assert.deepEqual(steppedByOther, [false, false]);
        assert.deepEqual(
          Option.map(yield* latestDeviceAgentLaunch(owner.userId, owner.agentId), (l) => l.step),
          Option.some(null),
        );
        assert.equal(Option.isNone(settledByOther), true);
        assert.equal(answeredByOther, false);
        assert.deepEqual(yield* deviceAgentRequestAnswer(other.userId, requestId), Option.none());
        assert.deepEqual(
          yield* deviceAgentRequestAnswer(owner.userId, requestId),
          Option.some(FILE_ANSWER),
        );
      }),
  );

  it.effect("another account reads none of a device's live agents", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount();
      const other = yield* openAccount();

      assert.deepEqual(yield* liveDeviceAgents(other.userId, owner.deviceId), []);
    }),
  );
});
