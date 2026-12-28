import { Schema } from "effect";
import { expect, test } from "vitest";
import { INBOX_LINE } from "./inbox-list-model.js";
import { MANAGER_CHAT_AUTHOR } from "./manager-chat-live.js";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "./manager-face.js";
import {
  MESSAGE_SEARCH_FIELD,
  MESSAGE_SEARCH_KIND,
  type MessageSearchHit,
  messageSearchHitSchema,
} from "./message-search-live.js";
import {
  MESSAGE_HIT_AUTHOR,
  MESSAGE_HIT_ICON,
  MESSAGE_HIT_OPENING,
  MESSAGE_HIT_WORDS,
  type MessageHitOpening,
  messageHitAuthor,
  messageHitIcon,
  messageHitMarks,
  messageHitOpening,
  messageHitPlaceName,
  messageHitPlaces,
  messageHitSnippet,
  messageHitWhere,
  messageHitWho,
  openedMessageHits,
  searchHitsShown,
} from "./message-search-model.js";

const HIT: MessageSearchHit = {
  rank: 1,
  kind: MESSAGE_SEARCH_KIND.MANAGER_CHAT,
  field: MESSAGE_SEARCH_FIELD.MESSAGE,
  id: "row-1",
  placeId: "agent-release",
  placeName: "Release Manager",
  workspaceId: "workspace-acme",
  agentId: "agent-release",
  chatId: "chat-1",
  threadRoot: null,
  itemId: null,
  taskId: null,
  taskNumber: null,
  authorKind: null,
  authorUserId: null,
  authorName: "Release Manager",
  at: 0,
  snippet: "the flaky deploy check passed on retry",
  marks: [[4, 16]],
};

test("each hit opens at its own message, and a hit with no place it can open is left out", () => {
  const opened = openedMessageHits([
    HIT,
    {
      ...HIT,
      id: "row-2",
      kind: MESSAGE_SEARCH_KIND.MANAGER_THREAD,
      chatId: "reply-2",
      threadRoot: "chat-1",
    },
    {
      ...HIT,
      id: "row-3",
      kind: MESSAGE_SEARCH_KIND.INBOX_THREAD,
      placeId: "item-3",
      itemId: "item-3",
      taskId: "task-3",
      chatId: null,
    },
    {
      ...HIT,
      id: "row-4",
      kind: MESSAGE_SEARCH_KIND.TASK,
      placeId: "task-4",
      taskId: "task-4",
      agentId: null,
      chatId: null,
    },
    { ...HIT, id: "row-5", kind: null },
    { ...HIT, id: "row-6", chatId: null },
  ]);

  const expected: readonly MessageHitOpening[] = [
    { kind: MESSAGE_HIT_OPENING.CHAT, agentId: "agent-release", messageId: "chat-1" },
    {
      kind: MESSAGE_HIT_OPENING.THREAD,
      agentId: "agent-release",
      threadRoot: "chat-1",
      messageId: "reply-2",
    },
    { kind: MESSAGE_HIT_OPENING.INBOX, itemId: "item-3", taskId: "task-3", messageId: "row-3" },
    { kind: MESSAGE_HIT_OPENING.TASK, taskId: "task-4" },
  ];

  expect(opened.map(({ opening }) => opening)).toEqual(expected);
  expect(messageHitOpening({ ...HIT, kind: null })).toBeUndefined();
});

test("hits group under their place in the order they came", () => {
  const places = messageHitPlaces(
    openedMessageHits([
      HIT,
      {
        ...HIT,
        id: "row-2",
        kind: MESSAGE_SEARCH_KIND.MANAGER_THREAD,
        chatId: "reply-2",
        threadRoot: "chat-1",
      },
      {
        ...HIT,
        id: "row-3",
        kind: MESSAGE_SEARCH_KIND.TASK,
        field: MESSAGE_SEARCH_FIELD.DESCRIPTION,
        placeId: "task-17",
        placeName: "Stabilize the preview pipeline",
        taskId: "task-17",
        taskNumber: 17,
        authorName: null,
      },
    ]),
  );

  expect(places.map((place) => place.hits.map(({ hit }) => hit.id))).toEqual([
    ["row-1", "row-2"],
    ["row-3"],
  ]);
});

test("marks past the snippet or overlapping one another are clipped to what it holds", () => {
  expect(
    messageHitMarks({
      ...HIT,
      snippet: "flaky deploy",
      marks: [
        [6, 12],
        [0, 8],
        [10, 40],
        [50, 60],
      ],
    }),
  ).toEqual([
    { start: 0, end: 8 },
    { start: 8, end: 12 },
  ]);
});

test("a snippet opens a few words before its first mark, and keeps its start when the mark is near", () => {
  const words = "The release went out this morning and everyone agreed the flaky deploy passed";
  const at = words.indexOf("deploy");
  const shown = messageHitSnippet({ ...HIT, snippet: words, marks: [[at, at + 6]] });

  expect(shown.snippet).toBe("… morning and everyone agreed the flaky deploy passed");
  expect(shown.marks.map(({ start, end }) => shown.snippet.slice(start, end))).toEqual(["deploy"]);
  expect(messageHitSnippet(HIT)).toEqual({ snippet: HIT.snippet, marks: messageHitMarks(HIT) });
});

test("the header names the author, and the place only where it says something more", () => {
  const task = {
    ...HIT,
    kind: MESSAGE_SEARCH_KIND.TASK,
    field: MESSAGE_SEARCH_FIELD.TITLE,
    placeName: "Stabilize the preview pipeline",
    taskNumber: 17,
    authorName: null,
  };

  expect(messageHitWho(HIT)).toBe("Release Manager");
  expect(messageHitWhere(HIT, "Acme")).toBeUndefined();
  expect(messageHitWhere({ ...HIT, authorName: "Ada" }, "Acme")).toBe("Release Manager");
  expect(
    messageHitWhere(
      { ...HIT, kind: MESSAGE_SEARCH_KIND.INBOX_THREAD, placeName: "Cut the release?" },
      "Acme",
    ),
  ).toBe("Cut the release?");
  expect(messageHitWho(task)).toBe(MESSAGE_HIT_WORDS.TITLE);
  expect(messageHitWhere(task, "Acme")).toBe("ACME-17");
  expect(messageHitWhere(task, undefined)).toBeUndefined();
  expect(messageHitWhere({ ...task, field: MESSAGE_SEARCH_FIELD.DESCRIPTION }, "Acme")).toBe(
    "ACME-17 Stabilize the preview pipeline",
  );
  expect(messageHitPlaceName(task, "Acme")).toBe("ACME-17 Stabilize the preview pipeline");
  expect(messageHitPlaceName(task, undefined)).toBe("Stabilize the preview pipeline");
});

test("each hit leads with its own place's icon, and a value this build cannot read draws the fallback", () => {
  const face = { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.TEAL };
  const read = Schema.decodeUnknownSync(messageSearchHitSchema);

  const item = {
    ...HIT,
    kind: MESSAGE_SEARCH_KIND.INBOX_THREAD,
    placeId: "item-3",
    itemId: "item-3",
    chatId: null,
  };

  const planned = {
    ...HIT,
    kind: MESSAGE_SEARCH_KIND.TASK,
    placeId: "task-4",
    agentId: null,
    chatId: null,
    taskId: "task-4",
  };

  expect(
    [
      read({ ...HIT, agentModel: "openai/gpt-5.2", agentFace: face }),
      read({ ...HIT, agentModel: null, agentFace: { character: 7 } }),
      read({ ...item, itemKind: INBOX_LINE.DECIDE }),
      read({ ...item, itemKind: "poll" }),
      read({ ...planned, taskStatus: "done" }),
      read({ ...planned, taskStatus: "blocked" }),
      read({ ...planned, kind: "transcript" }),
    ].map(messageHitIcon),
  ).toEqual([
    {
      kind: MESSAGE_HIT_ICON.MANAGER_OR_AGENT,
      agentId: "agent-release",
      model: "openai/gpt-5.2",
      face,
    },
    {
      kind: MESSAGE_HIT_ICON.MANAGER_OR_AGENT,
      agentId: "agent-release",
      model: undefined,
      face: undefined,
    },
    { kind: MESSAGE_HIT_ICON.INBOX, itemId: "item-3", line: INBOX_LINE.DECIDE },
    { kind: MESSAGE_HIT_ICON.INBOX, itemId: "item-3", line: undefined },
    { kind: MESSAGE_HIT_ICON.TASK, taskId: "task-4", status: "done" },
    { kind: MESSAGE_HIT_ICON.TASK, taskId: "task-4", status: undefined },
    { kind: MESSAGE_HIT_ICON.GENERIC },
  ]);
});

test("a hit leads with its author: a person by their user id, an agent by its id and face", () => {
  const face = { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.TEAL };

  expect(
    [
      {
        ...HIT,
        authorKind: MANAGER_CHAT_AUTHOR.PERSON,
        authorUserId: "user-ada",
        authorName: "Ada",
      },
      { ...HIT, authorKind: MANAGER_CHAT_AUTHOR.PERSON, authorName: "Grace" },
      {
        ...HIT,
        authorKind: MANAGER_CHAT_AUTHOR.AGENT,
        agentModel: "openai/gpt-5.2",
        agentFace: face,
      },
      { ...HIT, authorKind: MANAGER_CHAT_AUTHOR.AGENT, agentId: null },
      HIT,
    ].map(messageHitAuthor),
  ).toEqual([
    { kind: MESSAGE_HIT_AUTHOR.PERSON, userId: "user-ada", name: "Ada" },
    { kind: MESSAGE_HIT_AUTHOR.PERSON, userId: undefined, name: "Grace" },
    {
      kind: MESSAGE_HIT_AUTHOR.AGENT,
      agentId: "agent-release",
      model: "openai/gpt-5.2",
      face,
    },
    undefined,
    undefined,
  ]);
});

test("the device's hits stand until the service answers these words, and never empty what it answered before", () => {
  const kept = [{ ...HIT, id: "kept" }];
  const served = [HIT];

  expect(searchHitsShown(undefined, false, kept)).toBe(kept);
  expect(searchHitsShown(served, false, kept)).toBe(kept);
  expect(searchHitsShown(served, false, [])).toBe(served);
  expect(searchHitsShown([], true, kept)).toEqual([]);
});
