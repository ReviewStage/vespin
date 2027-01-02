import assert from "node:assert/strict";
import { Database } from "@repo/database/core/query";
import { readAgent } from "@repo/database/models/agent-store";
import { madeManagerInPlace } from "@repo/database/testing";
import type { WireBoundaryInput } from "@repo/wire";
import { Effect, Option, Schema } from "effect";
import { runSettings } from "../agents/settings-tool.js";
import { unparsedWire } from "../core.js";
import { openInbox } from "./agents-app-support.js";
import { managerCall } from "./inbox-asks.js";
import { CONNECTOR_ASKED_NOTHING, integrationConnectOf } from "./integration-connect.js";

const readSetting = Schema.decodeUnknownSync(
  Schema.Struct({
    setting: Schema.Struct({
      value: Schema.optionalKey(Schema.Union([Schema.String, Schema.Number, Schema.Boolean])),
    }),
  }),
);

export const OFFERED_EVERY_ACCOUNT = integrationConnectOf(() => CONNECTOR_ASKED_NOTHING);

export const managerOpened = Effect.gen(function* () {
  const inbox = yield* openInbox();
  const db = yield* Database;
  yield* madeManagerInPlace(inbox.agent.id);
  const manager = Option.getOrThrow(yield* readAgent(inbox.owner, inbox.agent.id));

  const settings = (input: WireBoundaryInput, offered = OFFERED_EVERY_ACCOUNT) =>
    inbox.run(
      runSettings(managerCall(manager), unparsedWire(input), () =>
        assert.fail("the sandbox was opened"),
      ).pipe(Effect.provide(offered)),
    );

  const settingNow = (key: string) =>
    Effect.map(settings({ action: "get", key }), (answered) => readSetting(answered).setting.value);

  return { ...inbox, db, manager, settings, settingNow };
});
