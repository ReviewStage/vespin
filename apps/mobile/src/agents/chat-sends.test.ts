import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { ACT_KIND } from "@repo/host/acts";
import { expect, it } from "vitest";
import type { Write } from "../use-write.js";
import { heldSends, sendChatAgain } from "./chat-sends.js";

it("lets go of a chat message's held pictures only once its retry lands", async () => {
  const line = { clientKey: "sent-1", text: "Ship it" };
  heldSends.set(line.clientKey, { id: line.clientKey, words: line.text, pictures: [] });

  const retry = (write: Write) =>
    sendChatAgain(
      {
        acts: {
          [ACT_KIND.AGENTS_CHAT_SEND]: () =>
            Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
        },
        write,
        refusedWords: () => "Not sent.",
        inPlace: () => undefined,
      },
      "agent-1",
      line,
    );

  await retry(() => Promise.resolve(false));
  expect(heldSends.get(line.clientKey)?.words).toBe("Ship it");

  await retry((_act, saying) => {
    saying?.done?.();

    return Promise.resolve(true);
  });

  expect(heldSends.get(line.clientKey)).toBeUndefined();
});
