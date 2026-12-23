import assert from "node:assert/strict";
import { arrayReadingKnown, itemKind } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { expect, test } from "vitest";
import { AGENT_ATTACHMENT_TYPE } from "./agent-wire.js";
import {
  ALL_STEPS,
  allStepsTicked,
  answerWithBox,
  draftHoldsPicks,
  EMPTY_INBOX_DRAFT,
  type FoldableDraft,
  foldedDraft,
  type InboxDraft,
  inboxItemReply,
  inboxMissing,
  inboxThreadSend,
  withAllSteps,
  withPicks,
  withStep,
  withTick,
} from "./inbox-draft.js";
import { sentStamp } from "./inbox-list-model.js";
import {
  answeredAsk,
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_OPTION_MEDIA,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxAnswers,
  type InboxItem,
  type InboxMessage,
  type InboxReadAsk,
  inboxAnswerMessage,
  inboxAnswersReply,
  inboxReadAskSchema,
  inboxStartTitle,
  inboxStartTitlePieces,
  inboxThreadLetGo,
  inboxThreadOlderDrawn,
  inboxThreadOlderOrReading,
  inboxThreadOlderSlidOn,
  inboxThreadSlideOf,
  inboxThreadWithOlder,
  inboxTodoTicks,
  knownOptionMedia,
  LINKED_MEDIA,
  linkedMediaOf,
  SETUP_CARD,
  START_TITLE_PIECE,
  standingAsk,
} from "./inbox-wire.js";
import { pageVersionNumberSchema, taskPagePlaceSchema } from "./page-wire.js";
import { wireUuidSchema } from "./service-wire.js";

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

const CHECKLIST: InboxReadAsk = {
  type: INBOX_ASK.DO,
  steps: ["Add the TXT record", "Add the CNAME record", "Verify the domain"],
  status: INBOX_ASK_STATUS.ANSWERED,
};

const ANSWERED_ITEM = { key: "f82e823f", title: "Domain: verified?" };

function lineWords(ask: InboxReadAsk, answers: InboxAnswers): string {
  const item = { ...ANSWERED_ITEM, thread: [{ ...said(1), id: ASK_ID, ask }] };

  const line = inboxAnswerMessage(
    item,
    inboxAnswersReply(answers, ""),
    inboxTodoTicks(item, answers),
  );

  const head = line.slice(line.indexOf("): ") + 3).split("\n")[0] ?? "";

  return head.endsWith(".") ? head.slice(0, -1) : head;
}

test.each([
  {
    answer: "none of these",
    ask: { ...DECIDE, status: INBOX_ASK_STATUS.ANSWERED },
    answers: { ask: ASK_ID, reply: INBOX_REPLY.CHOSE, choices: [] },
    words: "Chose none of these",
  },
  {
    answer: "a checklist partly ticked",
    ask: CHECKLIST,
    answers: { ask: ASK_ID, reply: INBOX_REPLY.ANSWERED, steps: [0, 2] },
    words: "Ticked 2 of 3 steps",
  },
  {
    answer: "a checklist sent with nothing ticked",
    ask: CHECKLIST,
    answers: { ask: ASK_ID, reply: INBOX_REPLY.NOT_DONE, steps: [] },
    words: "Ticked none of 3 steps",
  },
])("$answer reads the same on the stamp as in the agent's line", ({ ask, answers, words }) => {
  assert.equal(sentStamp(answers, ask).words, words);
  assert.equal(lineWords(ask, answers), words);
});

test.each([
  { kind: "decide", ask: { ...DECIDE } },
  { kind: "do", ask: { ...CHECKLIST, status: INBOX_ASK_STATUS.OPEN } },
  {
    kind: "form",
    ask: {
      type: INBOX_ASK.ANSWER,
      fields: [{ type: "text", label: "Account ID", required: true }],
      status: INBOX_ASK_STATUS.OPEN,
    } satisfies InboxReadAsk,
  },
])(
  "words alone answer a $kind ask from the member it waits on, and stay a message from anyone else",
  ({ ask }) => {
    const thread = [{ ...said(1), id: ASK_ID, ask }];
    const draft = { ...EMPTY_INBOX_DRAFT, note: "Which one is cheaper?" };

    assert.deepEqual(inboxThreadSend(thread, draft, true)?.answers, {
      ask: ASK_ID,
      reply: INBOX_REPLY.ANSWERED,
    });
    assert.equal(inboxThreadSend(thread, draft, false)?.answers, undefined);
  },
);

test("an option pressed on an open decide sends the words and pictures typed in its box with the pick", () => {
  const thread = [{ ...said(1), id: ASK_ID, ask: DECIDE }];
  const picture = { name: "card.png", mediaType: AGENT_ATTACHMENT_TYPE.PNG, data: "iVBORw0KGgo=" };
  const box = { ...EMPTY_INBOX_DRAFT, note: "Maybe a dropdown.", attachments: [picture] };
  const pressed = withPicks(EMPTY_INBOX_DRAFT, ["Payroll"]);

  expect(inboxThreadSend(thread, answerWithBox(pressed, box))).toEqual({
    text: "Maybe a dropdown.",
    attachments: [picture],
    answers: { ask: ASK_ID, reply: INBOX_REPLY.CHOSE, choices: ["Payroll"] },
  });
});

test("an option pressed while the box starts a new thread sends only the pick and leaves the box's words for that thread", () => {
  const thread = [{ ...said(1), id: ASK_ID, ask: DECIDE }];
  const box = { ...EMPTY_INBOX_DRAFT, note: "A new topic." };
  const pressed = withPicks(EMPTY_INBOX_DRAFT, ["Payroll"]);

  expect(inboxThreadSend(thread, answerWithBox(pressed, box, true))).toEqual({
    text: "",
    attachments: [],
    answers: { ask: ASK_ID, reply: INBOX_REPLY.CHOSE, choices: ["Payroll"] },
  });
});

test("a reply to an item awaiting approval carries its revision, and a reply to an open ask does not", () => {
  const awaiting: InboxItem = {
    id: ASK_ID,
    agentId: ASK_ID,
    key: "release",
    revision: 7,
    version: 9,
    title: "Release notes",
    needsReply: false,
    status: INBOX_STATUS.OPEN,
    thread: [said(1)],
    postedAt: 1,
    updatedAt: 1,
  };

  const asking = { ...awaiting, thread: [{ ...said(1), id: ASK_ID, ask: DECIDE }] };
  const noted = { ...EMPTY_INBOX_DRAFT, note: "Approved." };

  expect(inboxItemReply(awaiting, noted, undefined)).toEqual({
    text: "Approved.",
    attachments: [],
    revision: 7,
  });
  expect(inboxItemReply(asking, noted, undefined)).toEqual({
    text: "Approved.",
    attachments: [],
    answers: { ask: ASK_ID, reply: INBOX_REPLY.ANSWERED },
  });
});

test("a to-do sent from the box with nothing ticked says not done, words or not, and only from the member it waits on", () => {
  const thread = [{ ...said(1), id: ASK_ID, ask: { ...CHECKLIST, status: INBOX_ASK_STATUS.OPEN } }];
  const noted = { ...EMPTY_INBOX_DRAFT, note: "The registrar is down." };
  const notDone = { ask: ASK_ID, reply: INBOX_REPLY.NOT_DONE, steps: [] };

  expect(inboxThreadSend(thread, EMPTY_INBOX_DRAFT, true, true)?.answers).toEqual(notDone);
  expect(inboxThreadSend(thread, noted, true, true)?.answers).toEqual(notDone);
  expect(inboxMissing(thread, EMPTY_INBOX_DRAFT, true, true)).toBeUndefined();
  expect(inboxThreadSend(thread, EMPTY_INBOX_DRAFT, false, true)).toBeUndefined();
});

test("a reply that only reads words, as Slack's does, never closes a to-do as not done", () => {
  const thread = [{ ...said(1), id: ASK_ID, ask: { ...CHECKLIST, status: INBOX_ASK_STATUS.OPEN } }];

  expect(inboxThreadSend(thread, EMPTY_INBOX_DRAFT, true)).toBeUndefined();
  expect(inboxThreadSend(thread, { ...EMPTY_INBOX_DRAFT, note: "On it." }, true)?.answers).toEqual({
    ask: ASK_ID,
    reply: INBOX_REPLY.ANSWERED,
  });
});

test("ticking every step of an answer that said not done edits it to done", () => {
  const ask = { ...CHECKLIST, status: INBOX_ASK_STATUS.OPEN };
  const wasNotDone: InboxDraft = { ...EMPTY_INBOX_DRAFT, steps: [], press: INBOX_REPLY.NOT_DONE };
  const ticked = [0, 1, 2].reduce((draft, at) => withTick(ask, draft, at), wasNotDone);
  const thread = [{ ...said(1), id: ASK_ID, ask }];

  expect(inboxThreadSend(thread, ticked, true, true)?.answers).toEqual({
    ask: ASK_ID,
    reply: INBOX_REPLY.DONE,
    steps: [0, 1, 2],
  });
});

test("Select all ticks every step, then clears them, and a checklist sends what is ticked", () => {
  const ask = { ...CHECKLIST, status: INBOX_ASK_STATUS.OPEN };
  const thread = [{ ...said(1), id: ASK_ID, ask }];
  const some = withStep(ask, EMPTY_INBOX_DRAFT, 1);

  expect(allStepsTicked(ask, EMPTY_INBOX_DRAFT)).toBe(ALL_STEPS.NONE);
  expect(allStepsTicked(ask, some)).toBe(ALL_STEPS.SOME);
  expect(inboxThreadSend(thread, some)?.answers).toEqual({
    ask: ASK_ID,
    reply: INBOX_REPLY.ANSWERED,
    steps: [1],
  });

  const every = withAllSteps(ask, some);

  expect(allStepsTicked(ask, every)).toBe(ALL_STEPS.ALL);
  expect(inboxThreadSend(thread, every)?.answers).toEqual({
    ask: ASK_ID,
    reply: INBOX_REPLY.DONE,
    steps: [0, 1, 2],
  });
  expect(allStepsTicked(ask, withAllSteps(ask, every))).toBe(ALL_STEPS.NONE);
});

test("a form sends only the yes or no its member picked, never a No for a question left unanswered", () => {
  const ask = {
    type: INBOX_ASK.ANSWER,
    fields: [
      { type: "boolean", label: "Count it?", required: true },
      { type: "boolean", label: "Replace it?", required: true },
    ],
    status: INBOX_ASK_STATUS.OPEN,
  } satisfies InboxReadAsk;

  const thread = [{ ...said(1), id: ASK_ID, ask }];
  const draft = { ...EMPTY_INBOX_DRAFT, values: [{ label: "Count it?", value: true }] };

  assert.deepEqual(inboxThreadSend(thread, draft)?.answers, {
    ask: ASK_ID,
    reply: INBOX_REPLY.SUBMITTED,
    values: [{ label: "Count it?", value: true }],
  });
});

test("words on a setup ask stay a message, even from the member it waits on", () => {
  const ask = {
    type: INBOX_ASK.SETUP,
    card: SETUP_CARD.CONNECT,
    key: "gmail",
    title: "Connect Gmail",
    status: INBOX_ASK_STATUS.OPEN,
  } satisfies InboxReadAsk;

  const thread = [{ ...said(1), id: ASK_ID, ask }];
  const draft = { ...EMPTY_INBOX_DRAFT, note: "Which account?" };

  assert.deepEqual(inboxThreadSend(thread, draft, true), {
    text: "Which account?",
    attachments: [],
  });
});

test("a pick whose ask is not loaded still draws its chip, from the answer alone", () => {
  const answered = answeredAsk(undefined, {
    reply: INBOX_REPLY.CHOSE,
    choices: ["Offer a resend"],
  });

  assert.deepEqual(answered.picks, [{ label: "Offer a resend", recommended: false }]);
});

test("a thread started with neither words nor a file is titled Untitled item", () => {
  assert.equal(inboxStartTitle({ text: "" }), "Untitled item");
});

test("a thread started with no subject keeps its pictures and mentions as chips in place, with only the spaces its message wrote", () => {
  const MENTION = "[@Dean](https://vespin.dev/stage/person/rZjk4uUavHgqSq6fUd7vztIy9dgl341V)";
  const text = `T[Picture 1]his page broke, ${MENTION} look? [File: notes.txt] ${"more ".repeat(12)}`;

  expect(inboxStartTitle({ text })).toBe(
    "TPicture 1his page broke, Dean look? notes.txt more more…",
  );
  expect(
    inboxStartTitlePieces({
      text,
      attachments: [
        { name: "Picture 1", mediaType: "image/png" },
        { name: "notes.txt", mediaType: "text/plain" },
      ],
    }),
  ).toEqual([
    { kind: START_TITLE_PIECE.WORDS, words: "T" },
    { kind: START_TITLE_PIECE.FILE, name: "Picture 1", file: "Picture 1", mediaType: "image/png" },
    { kind: START_TITLE_PIECE.WORDS, words: "his page broke, " },
    {
      kind: START_TITLE_PIECE.LINK,
      label: "@Dean",
      target: "https://vespin.dev/stage/person/rZjk4uUavHgqSq6fUd7vztIy9dgl341V",
      name: "Dean",
    },
    { kind: START_TITLE_PIECE.WORDS, words: " look? " },
    { kind: START_TITLE_PIECE.FILE, name: "notes.txt", file: "notes.txt", mediaType: "text/plain" },
    { kind: START_TITLE_PIECE.WORDS, words: " more more…" },
  ]);
  expect(inboxStartTitlePieces({ text: "[Picture 1]\n\n**Fix** this" })).toEqual([
    { kind: START_TITLE_PIECE.FILE, name: "Picture 1", file: "Picture 1", mediaType: undefined },
  ]);
  expect(
    inboxStartTitlePieces({
      text: "",
      attachments: [{ name: "Picture 2", mediaType: "image/png" }],
    }),
  ).toEqual([
    { kind: START_TITLE_PIECE.FILE, name: "Picture 2", file: "Picture 2", mediaType: "image/png" },
  ]);
});

test("a thread's start title keeps a file's name whole when it holds Markdown characters, in words as in chips", () => {
  for (const [text, title, name] of [
    ["**See** [File: a*b~c.pdf] now", "See a*b~c.pdf now", "a*b~c.pdf"],
    ["[File: _draft_.md]", "_draft_.md", "_draft_.md"],
    ["[File: # plan.md] rename", "# plan.md rename", "# plan.md"],
  ] as const) {
    expect(inboxStartTitle({ text })).toBe(title);
    expect(inboxStartTitlePieces({ text })).toContainEqual({
      kind: START_TITLE_PIECE.FILE,
      name,
      file: name,
      mediaType: undefined,
    });
  }
});

test("a thread's start title leaves markers inside a link to the link, and keeps a long first chip, cut, beside its file's whole name", () => {
  const LONG = `${"quarterly board report ".repeat(4)}.pdf`;

  expect(
    inboxStartTitlePieces({
      text: '[**spec**](https://example.com "[Picture 1]") [File: notes.txt]',
      attachments: [{ name: "notes.txt", mediaType: "text/plain" }],
    }),
  ).toEqual([
    { kind: START_TITLE_PIECE.LINK, label: "spec", target: "https://example.com", name: "spec" },
    { kind: START_TITLE_PIECE.WORDS, words: " " },
    { kind: START_TITLE_PIECE.FILE, name: "notes.txt", file: "notes.txt", mediaType: "text/plain" },
  ]);

  for (const pieces of [
    inboxStartTitlePieces({ text: `[File: ${LONG}] later` }),
    inboxStartTitlePieces({
      text: "",
      attachments: [{ name: LONG, mediaType: "application/pdf" }],
    }),
  ]) {
    expect(pieces).toHaveLength(1);
    const [chip] = pieces;

    expect(chip?.kind).toBe(START_TITLE_PIECE.FILE);
    expect(chip?.kind === START_TITLE_PIECE.FILE ? [chip.name, chip.file] : []).toEqual([
      `${LONG.slice(0, 59).trimEnd()}…`,
      LONG,
    ]);
  }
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
  assert.equal(inboxThreadLetGo(carried, [said(1), ...run(102)]), undefined);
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

  const slid = [said(1), ...run(52)];
  assert.deepEqual(createdAt(inboxThreadOlderDrawn(older, slid)), []);
  assert.equal(inboxThreadOlderDrawn(older, slid).before, said(52).id);
  const slide = inboxThreadSlideOf(older, carried, slid);
  assert.ok(slide !== undefined);
  assert.deepEqual(
    createdAt(inboxThreadOlderDrawn(inboxThreadOlderSlidOn(older, slide), slid)),
    [49, 50, 51],
  );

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

const RELEASED_MEDIA_TYPES: readonly string[] = ["file", "page", "link"];

const releasedOptionMediaSchema = arrayReadingKnown(
  EffectSchema.Union([
    EffectSchema.Struct({
      type: itemKind(EffectSchema.Literal("file")),
      attachmentId: wireUuidSchema,
      mediaType: EffectSchema.String,
      caption: EffectSchema.optionalKey(EffectSchema.String),
    }),
    EffectSchema.Struct({
      type: itemKind(EffectSchema.Literal("page")),
      pageId: wireUuidSchema,
      version: pageVersionNumberSchema,
      title: EffectSchema.String,
      place: taskPagePlaceSchema,
    }),
    EffectSchema.Struct({
      type: itemKind(EffectSchema.Literal("link")),
      url: EffectSchema.String,
      label: EffectSchema.optionalKey(EffectSchema.String),
    }),
    EffectSchema.Struct({
      type: EffectSchema.String.check(
        EffectSchema.makeFilter((type) => !RELEASED_MEDIA_TYPES.includes(type)),
      ),
    }),
  ]),
).check(EffectSchema.isMinLength(1));

const AGENT_PAGE_PIECE = {
  type: INBOX_OPTION_MEDIA.AGENT_PAGE,
  pageId: "6f1c2a8e-3b4d-4e5f-8a9b-0c1d2e3f4a5b",
  version: 2,
  title: "Plan",
  place: { agentId: "agent-7" },
};

test("a page on no task decodes as a page piece on this build", () => {
  const ask = EffectSchema.decodeUnknownSync(inboxReadAskSchema)({
    type: INBOX_ASK.DECIDE,
    options: [{ label: "This one", media: [AGENT_PAGE_PIECE] }, { label: "Neither" }],
    status: INBOX_ASK_STATUS.OPEN,
  });

  expect(ask.type === INBOX_ASK.DECIDE && "options" in ask).toBe(true);
  const options = ask.type === INBOX_ASK.DECIDE && "options" in ask ? ask.options : [];
  expect(options[0] === undefined ? [] : knownOptionMedia(options[0])).toEqual([AGENT_PAGE_PIECE]);
});

test("an option's link to a picture or a recording on the public store draws as that media", () => {
  const store = "https://store.public.blob.vercel-storage.com/pr-evidence/o/r/pr-1";

  expect(linkedMediaOf(`${store}/focus.1e8389633a70.gif`)).toBe(LINKED_MEDIA.PICTURE);
  expect(linkedMediaOf(`${store}/flow.WEBM`)).toBe(LINKED_MEDIA.RECORDING);
  expect(linkedMediaOf(`${store}/notes.pdf`)).toBeUndefined();
  expect(linkedMediaOf("https://example.com/focus.gif")).toBeUndefined();
  expect(linkedMediaOf("http://store.public.blob.vercel-storage.com/focus.gif")).toBeUndefined();
});

const releasedOptionSchema = EffectSchema.Struct({
  label: EffectSchema.String,
  media: EffectSchema.optionalKey(releasedOptionMediaSchema),
});

test("a released build decodes an option carrying a page on no task, the piece as unknown media", () => {
  const read = EffectSchema.decodeUnknownSync(releasedOptionSchema)({
    label: "This one",
    media: [AGENT_PAGE_PIECE],
  });

  expect(read).toEqual({ label: "This one", media: [{ type: INBOX_OPTION_MEDIA.AGENT_PAGE }] });
});

test("draftHoldsPicks ignores blank form values and recognizes real picks", () => {
  expect(draftHoldsPicks({ choices: [], values: [] })).toBe(false);
  expect(draftHoldsPicks({ choices: [], values: [{ label: "Region", value: "" }] })).toBe(false);
  expect(draftHoldsPicks({ choices: [], values: [{ label: "Region", value: "   " }] })).toBe(false);
  expect(draftHoldsPicks({ choices: [], values: [{ label: "Region", value: "us-east" }] })).toBe(
    true,
  );
  expect(draftHoldsPicks({ choices: [], values: [{ label: "Retries", value: 0 }] })).toBe(true);
  expect(draftHoldsPicks({ choices: [], values: [{ label: "Confirm", value: false }] })).toBe(true);
  expect(draftHoldsPicks({ choices: ["Ship"], values: [] })).toBe(true);
  expect(draftHoldsPicks({ choices: [], values: [], steps: [0] })).toBe(true);
  expect(draftHoldsPicks({ choices: [], values: [], press: INBOX_REPLY.APPROVED })).toBe(true);
});

test("foldedDraft keeps existing picks, takes incoming picks over empty or blank ones, and joins text and attachments", () => {
  const one = { name: "a.png", mediaType: AGENT_ATTACHMENT_TYPE.PNG, data: "YQ==" } as const;
  const other = { name: "b.png", mediaType: AGENT_ATTACHMENT_TYPE.PNG, data: "Yg==" } as const;

  const empty: FoldableDraft = { text: "", attachments: [], choices: [], values: [] };

  const bothPicks = foldedDraft(
    {
      ...empty,
      text: "thread note",
      attachments: [one],
      choices: ["Keep"],
      revision: 2,
    },
    {
      ...empty,
      text: "ask note",
      attachments: [other],
      choices: ["Incoming"],
      revision: 3,
    },
  );

  expect(bothPicks).toEqual({
    text: "thread note\nask note",
    attachments: [one, other],
    choices: ["Keep"],
    values: [],
    revision: 2,
  });

  const onlyWasPicks = foldedDraft(
    { ...empty, text: "thread note", choices: ["Keep"], revision: 2 },
    { ...empty, text: "ask note", values: [{ label: "Reason", value: "   " }], revision: 3 },
  );

  expect(onlyWasPicks).toEqual({
    text: "thread note\nask note",
    attachments: [],
    choices: ["Keep"],
    values: [],
    revision: 2,
  });

  const onlyLeftPicks = foldedDraft(
    { ...empty, text: "", values: [{ label: "Reason", value: "   " }], revision: 2 },
    {
      ...empty,
      text: "ask note",
      attachments: [other],
      choices: ["Incoming"],
      steps: [1],
      press: INBOX_REPLY.CHOSE,
      revision: 3,
    },
  );

  expect(onlyLeftPicks).toEqual({
    text: "ask note",
    attachments: [other],
    choices: ["Incoming"],
    values: [],
    steps: [1],
    press: INBOX_REPLY.CHOSE,
    revision: 3,
  });
});
