import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACTOR_KIND, accountActor, creatorActor, SOMEONE_REASON } from "@repo/ui/actor-model";
import { describe, expect, test } from "vitest";
import { chatPersonSender } from "./member-directory.js";

const NOBODY = { members: [], former: [] };

const DEAN = {
  userId: "user-dean",
  name: "Dean Stratakos",
  email: "dean@vespin.dev",
  role: WORKSPACE_ROLE.OWNER,
} as const;

const GRACE = {
  userId: "user-grace",
  name: "Grace Hopper",
  email: "grace@vespin.dev",
  role: WORKSPACE_ROLE.MEMBER,
} as const;

const DEAN_ACCOUNT = accountActor({ id: DEAN.userId, name: DEAN.name, email: DEAN.email });

test("a Manager chat message a Slack author wrote names them with their Slack photo", () => {
  const picture = "https://avatars.slack-edge.com/2026-12-01/hunter_72.png";

  const sender = chatPersonSender(
    { authorUserId: null, authorName: "Hunter", slackAuthorPicture: picture },
    NOBODY,
    undefined,
  );

  expect(sender).toMatchObject({ kind: ACTOR_KIND.SOMEONE, name: "Hunter", pictureUrl: picture });
});

describe("creatorActor", () => {
  test("prefers fromMessage.requesterUserId over credential owner so a teammate's request is not shown as you", () => {
    const actor = creatorActor(
      {
        ownerId: DEAN.userId,
        createdBy: { userId: DEAN.userId, name: DEAN.name },
        fromMessage: { requesterUserId: GRACE.userId },
      },
      { members: [DEAN, GRACE], readerId: DEAN.userId, former: [] },
      DEAN_ACCOUNT,
    );

    expect(actor).toMatchObject({
      kind: ACTOR_KIND.PERSON,
      userId: GRACE.userId,
      name: GRACE.name,
      you: false,
    });
  });

  test("renders fromMessage.slackAuthor with their Slack photo instead of falling back to the Manager owner", () => {
    const picture = "https://avatars.slack-edge.com/2026-12-01/hunter_72.png";

    const actor = creatorActor(
      {
        ownerId: DEAN.userId,
        createdBy: { userId: DEAN.userId, name: DEAN.name },
        fromMessage: { slackAuthor: { name: "Hunter", picture } },
      },
      { members: [DEAN, GRACE], readerId: DEAN.userId, former: [] },
      DEAN_ACCOUNT,
    );

    expect(actor).toEqual({
      kind: ACTOR_KIND.SOMEONE,
      reason: SOMEONE_REASON.UNNAMED,
      name: "Hunter",
      pictureUrl: picture,
    });
  });

  test("does not fall back to task ownerId when fromMessage.requesterUserId is not in the directory", () => {
    const actor = creatorActor(
      {
        ownerId: DEAN.userId,
        createdBy: { userId: DEAN.userId, name: DEAN.name },
        fromMessage: { requesterUserId: "user-unknown" },
      },
      { members: [DEAN], readerId: DEAN.userId, former: [] },
      DEAN_ACCOUNT,
    );

    expect(actor).toEqual({
      kind: ACTOR_KIND.SOMEONE,
      reason: SOMEONE_REASON.UNNAMED,
      userId: "user-unknown",
    });
  });

  test("resolves a former member requester without falling back to the credential owner", () => {
    const actor = creatorActor(
      {
        ownerId: DEAN.userId,
        createdBy: { userId: DEAN.userId, name: DEAN.name },
        fromMessage: { requesterUserId: "user-former" },
      },
      {
        members: [DEAN],
        readerId: DEAN.userId,
        former: [{ userId: "user-former", name: "Alan Turing" }],
      },
      DEAN_ACCOUNT,
    );

    expect(actor).toMatchObject({
      kind: ACTOR_KIND.SOMEONE,
      reason: SOMEONE_REASON.FORMER,
      userId: "user-former",
      name: "Alan Turing",
    });
  });
});
