import { expect, it } from "@effect/vitest";
import { readMessageQuote } from "@repo/database/models/message-quotes";
import {
  getTestDB,
  openAccount,
  openManagerAgent,
  openPrivateManager,
  openWorkspace,
  takeChatLine,
} from "@repo/database/testing";
import { QUOTE_PLACE } from "@repo/features/message-preview-wire";
import { Effect, Option } from "effect";
import { keepQuotesOfSend } from "./message-quotes.js";

const HOLDER = "a1a1a1a1";
const LINKED = "b2b2b2b2";

it.layer(getTestDB())("a link to a private Manager's message", (it) => {
  it.effect("keeps its words in that Manager's own chat and in no other", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      const source = yield* openPrivateManager(owner, workspace);
      const otherPrivate = yield* openPrivateManager(owner, workspace);
      const shared = yield* openManagerAgent(owner, workspace);
      yield* takeChatLine(source, { member: owner, chatId: LINKED, turnId: null });

      const keptIn = (place: typeof shared) =>
        Effect.gen(function* () {
          yield* takeChatLine(place, { member: owner, chatId: HOLDER, turnId: null });
          const holder = { agentId: place.id, messageId: HOLDER };

          yield* keepQuotesOfSend({
            senderUserId: owner,
            holder,
            place: { kind: QUOTE_PLACE.CHAT, agentId: place.id },
            text: `See https://vespin.dev/acme/agent/${source.id}/message/${LINKED}`,
            showLinked: true,
          });

          const linked = { agentId: source.id, messageId: LINKED };

          return Option.isSome(yield* readMessageQuote(owner, { holder, linked }));
        });

      expect(yield* Effect.forEach([source, otherPrivate, shared], keptIn)).toEqual([
        true,
        false,
        false,
      ]);
    }),
  );
});
