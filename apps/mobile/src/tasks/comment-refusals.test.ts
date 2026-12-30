import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type { Href } from "expo-router";
import { expect, it } from "vitest";
import { accountGeneration, followAccount } from "../account-session.js";
import type { HeldPicture } from "../use-attached-pictures.js";
import { openingThread, putsBack, sentBack, standingThread } from "./comment-refusals.js";
import { keepStartDraft, putBackStartDraft, startDraftOf } from "./comment-start-drafts.js";

const pathname = "/task-comment/new";

const picture: HeldPicture = {
  id: "pic-1",
  file: { name: "shot.png", mediaType: "image/png", data: "iVBORw0KGgo=" },
};

it.each<{ kind: string; field: Href }>([
  {
    kind: "description",
    field: { pathname, params: { task: "t", from: "0", to: "4", quote: "Ship", again: "one" } },
  },
  { kind: "page", field: { pathname, params: { task: "t", page: "p", version: "1", title: "" } } },
])(
  "sends the member back to a $kind comment refused before its thread has focus",
  ({ kind, field }) => {
    const wentTo: Href[] = [];

    openingThread(kind);
    expect(sentBack(kind, field)).toBe(true);
    expect(wentTo).toEqual([]);

    const leave = standingThread(kind, (to) => wentTo.push(to));
    leave();
    standingThread(kind, (to) => wentTo.push(to))();

    expect(wentTo).toEqual([field]);
  },
);

it("puts a refused draft back only when the newer draft holds no words and no pictures", () => {
  expect(putsBack(undefined)).toBe(true);
  expect(putsBack({ words: "  \n", pictures: [] })).toBe(true);
  expect(putsBack({ words: "Next note", pictures: [] })).toBe(false);
  expect(putsBack({ words: "", pictures: [picture] })).toBe(false);
});

it("keeps a picture attached while a description comment is in flight when the send is refused", () => {
  const block = { from: 0, to: 12, quote: "Ship on time" };
  const sent = { words: "First try", files: [], key: "k-1", threadId: "th-1" };

  keepStartDraft("task-1", block, {
    quote: block.quote,
    words: sent.words,
    pictures: [],
    sent: undefined,
  });

  const generation = accountGeneration();
  keepStartDraft("task-1", block, undefined);

  keepStartDraft("task-1", block, {
    quote: block.quote,
    words: "",
    pictures: [picture],
    sent: undefined,
  });

  expect(
    putBackStartDraft("task-1", block, generation, {
      quote: block.quote,
      words: sent.words,
      pictures: [],
      sent,
      note: "Could not post.",
    }),
  ).toBe(false);

  expect(startDraftOf("task-1", block)).toEqual({
    quote: block.quote,
    words: "",
    pictures: [picture],
    sent: undefined,
  });

  keepStartDraft("task-1", block, undefined);

  expect(
    putBackStartDraft("task-1", block, generation, {
      quote: block.quote,
      words: sent.words,
      pictures: [],
      sent,
      note: "Could not post.",
    }),
  ).toBe(true);

  expect(startDraftOf("task-1", block)?.words).toBe(sent.words);

  const differentQuote = { from: 0, to: 12, quote: "Different paragraph" };
  keepStartDraft("task-1", differentQuote, {
    quote: differentQuote.quote,
    words: "",
    pictures: [],
    sent: undefined,
  });

  expect(
    putBackStartDraft("task-1", block, generation, {
      quote: block.quote,
      words: sent.words,
      pictures: [],
      sent,
      note: "Could not post.",
    }),
  ).toBe(false);

  followAccount({
    status: ACCOUNT_STATUS.SIGNED_IN,
    id: "account-a",
    email: "ada@example.com",
    provider: ACCOUNT_PROVIDER.GITHUB,
  });
  followAccount({ status: ACCOUNT_STATUS.SIGNED_OUT });
  expect(startDraftOf("task-1", differentQuote)).toBeUndefined();
  expect(
    putBackStartDraft("task-1", block, generation, {
      quote: block.quote,
      words: sent.words,
      pictures: [],
      sent,
    }),
  ).toBe(false);
});
