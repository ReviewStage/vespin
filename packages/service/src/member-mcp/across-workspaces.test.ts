import { expect, it } from "@effect/vitest";
import { ACTION_RESULT_STATUS } from "@repo/wire";
import { Effect } from "effect";
import { readAcrossWorkspaces } from "./across-workspaces.js";

const rowsOf = (count: number) =>
  Array.from({ length: count }, (_, place) => ({ id: `a${place}` }));

const WORKSPACES = [
  {
    id: "w-busy",
    slug: "busy",
    name: "Busy Labs",
    answer: { status: ACTION_RESULT_STATUS.ACCEPTED, agents: rowsOf(30), nextOffset: null },
  },
  {
    id: "w-quiet",
    slug: "quiet",
    name: "Quiet",
    answer: { status: ACTION_RESULT_STATUS.ACCEPTED, agents: rowsOf(2), nextOffset: null },
  },
  {
    id: "w-refused",
    slug: "refused",
    name: "Refused",
    answer: { status: ACTION_RESULT_STATUS.REJECTED, reason: "Not run." },
  },
  {
    id: "w-late",
    slug: "late",
    name: "Late",
    answer: { status: ACTION_RESULT_STATUS.ACCEPTED, agents: rowsOf(40), nextOffset: 50 },
  },
  {
    id: "w-more-one",
    slug: "more-one",
    name: "More One",
    answer: { status: ACTION_RESULT_STATUS.ACCEPTED, agents: rowsOf(1), nextOffset: null },
  },
  {
    id: "w-more-two",
    slug: "more-two",
    name: "More Two",
    answer: { status: ACTION_RESULT_STATUS.ACCEPTED, agents: rowsOf(1), nextOffset: null },
  },
];

it.effect(
  "groups each workspace's answer under its name, holds a group to its rows with nextOffset reading on, cuts the groups past the answer's bound, and counts the workspaces whose marks would pass it",
  () =>
    Effect.gen(function* () {
      const answer = yield* readAcrossWorkspaces(
        WORKSPACES,
        "agents",
        (workspaceId) =>
          Effect.succeed(WORKSPACES.find(({ id }) => id === workspaceId)?.answer ?? {}),
        { groupRows: 20, answerChars: 800 },
      );

      expect(answer).toEqual({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        workspaces: [
          {
            workspace: { id: "w-busy", slug: "busy", name: "Busy Labs", keyPrefix: "BL" },
            status: ACTION_RESULT_STATUS.ACCEPTED,
            agents: rowsOf(20),
            nextOffset: 20,
          },
          {
            workspace: { id: "w-quiet", slug: "quiet", name: "Quiet", keyPrefix: "QUIE" },
            status: ACTION_RESULT_STATUS.ACCEPTED,
            agents: rowsOf(2),
            nextOffset: null,
          },
          {
            workspace: { id: "w-refused", slug: "refused", name: "Refused", keyPrefix: "REFU" },
            status: ACTION_RESULT_STATUS.REJECTED,
            reason: "Not run.",
          },
          {
            workspace: { id: "w-late", slug: "late", name: "Late", keyPrefix: "LATE" },
            cut: true,
          },
        ],
        omittedWorkspaces: 2,
      });
    }),
);
