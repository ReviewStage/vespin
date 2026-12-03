import assert from "node:assert/strict";
import { test } from "vitest";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_OLDER_ASK,
  INBOX_STATUS,
  type InboxMessage,
  type InboxReadAsk,
  inboxOlderAskHeldOff,
  inboxStartTitle,
  inboxThreadLetGo,
  inboxThreadOlderDrawn,
  inboxThreadOlderOrReading,
  inboxThreadOlderSlidOn,
  inboxThreadSlideOf,
  inboxThreadWithOlder,
  standingAsk,
} from "./inbox-wire.js";

const ASK_ID = "6f1c2a4e-1b9d-4c7e-9a52-3d8e0f4b7c11";

const DECIDE: InboxReadAsk = {
  type: INBOX_ASK.DECIDE,
  options: [{ label: "Operating" }, { label: "Payroll" }],
  status: INBOX_ASK_STATUS.OPEN,
};

test("an ask kept open reads as the item holds it: open, replaced, answered, or withdrawn with why", () => {
  const open = { status: INBOX_STATUS.OPEN, openAskMessageId: ASK_ID, closedReason: null };
  assert.deepEqual(standingAsk(DECIDE, ASK_ID, open), DECIDE);
  assert.equal(
    standingAsk(DECIDE, ASK_ID, { ...open, openAskMessageId: null }).status,
    INBOX_ASK_STATUS.REPLACED,
  );
  assert.equal(
    standingAsk(DECIDE, ASK_ID, { ...open, status: INBOX_STATUS.ANSWERED }).status,
    INBOX_ASK_STATUS.ANSWERED,
  );
  assert.deepEqual(
    standingAsk(DECIDE, ASK_ID, {
      ...open,
      status: INBOX_STATUS.CLOSED,
      closedReason: "Found the key.",
    }),
    { ...DECIDE, status: INBOX_ASK_STATUS.WITHDRAWN, withdrawnReason: "Found the key." },
  );
});

test("a thread started with neither words nor a file is titled Untitled item", () => {
  assert.equal(inboxStartTitle({ text: "" }), "Untitled item");
});

test("a thread started with no subject is titled by its message's first line that says anything, as plain words cut on a word, else by its first file's name", () => {
  const PDF = { name: "invoice.pdf", mediaType: "application/pdf", data: "JVBERi0=" } as const;
  assert.equal(inboxStartTitle({ title: "Pricing", text: "Anything." }), "Pricing");
  assert.equal(
    inboxStartTitle({ text: "\n## Annual plan **copy**\nDraft it too." }),
    "Annual plan copy",
  );
  assert.equal(
    inboxStartTitle({
      text: "- see [@pricing.tsx](https://github.com/acme/app/blob/HEAD/pricing.tsx)",
    }),
    "see pricing.tsx",
  );
  assert.equal(
    inboxStartTitle({
      text: "Can you also draft the annual plan copy for the pricing table and the checkout page?",
    }),
    "Can you also draft the annual plan copy for the pricing…",
  );
  assert.equal(inboxStartTitle({ text: "", attachments: [PDF] }), "invoice.pdf");
  assert.equal(
    inboxStartTitle({ text: "[File: invoice.pdf] is wrong", attachments: [PDF] }),
    "invoice.pdf is wrong",
  );
  assert.equal(
    inboxStartTitle({
      text: "",
      attachments: [{ ...PDF, name: `${"q3 board report ".repeat(12)}.pdf` }],
    }).length <= 61,
    true,
    "a long file name is cut as a long line is",
  );
  assert.equal(
    inboxStartTitle({ text: "```typescript\nconst total = 1;\n```" }),
    "const total = 1;",
    "a code fence's language is no title",
  );
  assert.equal(
    inboxStartTitle({
      text: "Read [the guide](https://example.com/guide_(draft)) before merging",
    }),
    "Read the guide before merging",
  );

  for (const rule of ["---", "***", "_ _ _"]) {
    assert.equal(
      inboxStartTitle({ text: `${rule}\nPlease review the pricing change` }),
      "Please review the pricing change",
      `a ${rule} break is no title`,
    );
  }

  assert.equal(
    inboxStartTitle({ text: "_Why_ does get_user_id return null in __init__.py?" }),
    "Why does get_user_id return null in init.py?",
  );
  assert.equal(
    inboxStartTitle({ text: "[](".repeat(2_000) }).length <= 61,
    true,
    "a line of unclosed links is cut as any other",
  );
});

/** A message of a thread said at `createdAt`, its id naming the instant. */
function said(createdAt: number): InboxMessage {
  return {
    id: `00000000-0000-4000-8000-${String(createdAt).padStart(12, "0")}`,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text: `Said at ${createdAt}`,
    createdAt,
  };
}

test("an older page lands between a thread's first message and those drawn after it, moving none of them", () => {
  const drawn = [said(1), said(10), said(11), said(12)];
  // Note that the page reaches the thread's first message, which the thread already draws.
  const page = [said(1), said(5), said(6)];

  assert.deepEqual(
    inboxThreadWithOlder(drawn, page).map((message) => message.createdAt),
    [1, 5, 6, 10, 11, 12],
  );
});

test("a thread's earlier pages keep what its newest run let go only while the run slides on, and are read again where it no longer joins them", () => {
  const run = (from: number) => Array.from({ length: 50 }, (_, at) => said(from + at));
  const carried = [said(1), ...run(51)];

  assert.deepEqual(
    inboxThreadLetGo(carried, [said(1), ...run(52)])?.map((message) => message.createdAt),
    [51],
  );
  // Note that after a stretch offline the run starts past every message carried, so 101 was never seen.
  assert.equal(inboxThreadLetGo(carried, [said(1), ...run(102)]), undefined);
  // Note that an ask pinned outside the run, 20, leaves it as it is withdrawn, so a copy held of it is stale.
  assert.equal(inboxThreadLetGo([said(1), said(20), ...run(51)], carried), undefined);
});

test("a thread's held earlier pages are drawn only while they join beneath its carried run, a slide keeping them joined", () => {
  const run = (from: number) => Array.from({ length: 50 }, (_, at) => said(from + at));
  const carried = [said(1), ...run(51)];
  const older = { top: said(51).id, messages: [said(49), said(50)], next: said(49).id };

  const createdAt = (drawn: { readonly messages: readonly InboxMessage[] }) =>
    drawn.messages.map((message) => message.createdAt);

  assert.deepEqual(createdAt(inboxThreadOlderDrawn(older, carried)), [49, 50]);
  assert.equal(inboxThreadOlderDrawn(older, carried).before, said(49).id);

  // Note that a reply slides the run past 51, which the pages then hold, read below 52.
  const slid = [said(1), ...run(52)];
  assert.deepEqual(createdAt(inboxThreadOlderDrawn(older, slid)), []);
  assert.equal(inboxThreadOlderDrawn(older, slid).before, said(52).id);
  const slide = inboxThreadSlideOf(older, carried, slid);
  assert.ok(slide !== undefined);
  assert.deepEqual(
    createdAt(inboxThreadOlderDrawn(inboxThreadOlderSlidOn(older, slide), slid)),
    [49, 50, 51],
  );

  // Note that a page's copy of an ask still open that the thread no longer carries is stale, so the pages are read again.
  const asked = { ...said(50), ask: { ...DECIDE, status: INBOX_ASK_STATUS.OPEN } };
  assert.deepEqual(createdAt(inboxThreadOlderDrawn({ ...older, messages: [asked] }, carried)), []);
});

test("a reply landing while a thread's first earlier page is read slides beneath that page, so it joins the run as it lands", () => {
  const run = (from: number) => Array.from({ length: 50 }, (_, at) => said(from + at));
  const carried = [said(1), ...run(51)];
  const slid = [said(1), ...run(52)];

  const slide = inboxThreadSlideOf(
    inboxThreadOlderOrReading(undefined, said(51).id),
    carried,
    slid,
  );

  assert.deepEqual(slide, { from: said(51).id, top: said(52).id, messages: [said(51)] });
});

test("a page that landed holds off no ask of the same cursor, so pages that stopped joining the thread are read again", () => {
  const ask = { itemId: "item", before: "start" };

  assert.equal(
    inboxOlderAskHeldOff({ ...ask, standing: INBOX_OLDER_ASK.LANDED }, "item", "start", false),
    false,
  );
  assert.equal(
    inboxOlderAskHeldOff({ ...ask, standing: INBOX_OLDER_ASK.READING }, "item", "start", false),
    true,
  );
  assert.equal(
    inboxOlderAskHeldOff({ ...ask, standing: INBOX_OLDER_ASK.FAILED }, "item", "start", false),
    true,
  );
  assert.equal(
    inboxOlderAskHeldOff({ ...ask, standing: INBOX_OLDER_ASK.FAILED }, "item", "start", true),
    false,
  );
});
