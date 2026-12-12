import { ACTOR_KIND } from "@repo/ui/actor-model";
import { expect, test } from "vitest";
import { chatPersonSender } from "./member-directory.js";

const NOBODY = { members: [], former: [] };

test("a Manager chat message a Slack author wrote names them with their Slack photo", () => {
  const picture = "https://avatars.slack-edge.com/2026-12-01/hunter_72.png";

  const sender = chatPersonSender(
    { authorUserId: null, authorName: "Hunter", slackAuthorPicture: picture },
    NOBODY,
    undefined,
  );

  expect(sender).toMatchObject({ kind: ACTOR_KIND.SOMEONE, name: "Hunter", pictureUrl: picture });
});
