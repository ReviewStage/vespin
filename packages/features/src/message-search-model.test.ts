import { expect, test } from "vitest";
import {
  MESSAGE_SEARCH_FIELD,
  MESSAGE_SEARCH_KIND,
  type MessageSearchHit,
} from "./message-search-live.js";
import {
  MESSAGE_HIT_OPENING,
  MESSAGE_HIT_WORDS,
  type MessageHitOpening,
  messageHitMarks,
  messageHitOpening,
  messageHitPlaceHeading,
  messageHitPlaceName,
  messageHitPlaces,
  messageHitWho,
  openedMessageHits,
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

test("hits group under their place in the order they came, and a task's heading carries its key", () => {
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

  expect(places.map((place) => messageHitPlaceHeading(place, "Acme"))).toEqual([
    "Manager chat · Release Manager",
    "Task · ACME-17 Stabilize the preview pipeline",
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

test("the who-line names the author, marks a thread reply, and says which part of a task matched", () => {
  const task = {
    ...HIT,
    kind: MESSAGE_SEARCH_KIND.TASK,
    field: MESSAGE_SEARCH_FIELD.TITLE,
    placeName: "Stabilize the preview pipeline",
    taskNumber: 17,
    authorName: null,
  };

  expect(messageHitWho(HIT)).toBe("Release Manager");
  expect(messageHitWho({ ...HIT, kind: MESSAGE_SEARCH_KIND.MANAGER_THREAD })).toBe(
    "Release Manager · thread",
  );
  expect(messageHitWho(task)).toBe(MESSAGE_HIT_WORDS.TITLE);
  expect(messageHitPlaceName(task, "Acme")).toBe("ACME-17 Stabilize the preview pipeline");
  expect(messageHitPlaceName(task, undefined)).toBe("Stabilize the preview pipeline");
});
