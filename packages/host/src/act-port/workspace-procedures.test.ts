import { Effect } from "effect";
import { expect, onTestFinished, test } from "vitest";
import { ACCOUNT_ASK_ACT_KIND } from "../contract/index.js";
import { testActPort, workspaceProcedures } from "./testing.js";

test("connecting your Slack account opens Slack with the landing its sign-in sheet closes at", async () => {
  const url = "https://slack.com/oauth/v2/authorize";
  const slackLanding = "https://vespin.dev/integrations/landing";
  const opened: (string | undefined)[][] = [];
  const unasked = () => Effect.die("only the Slack account is connected");

  const port = testActPort<undefined>(
    workspaceProcedures(
      {
        openExternal: async (address, landing) => {
          opened.push([address, landing]);
        },
        slackLanding,
      },
      {
        WORKSPACE_SLACK_BOT_INSTALL: unasked,
        WORKSPACE_LINEAR_INSTALL: unasked,
        WORKSPACE_GITHUB_CONNECT: unasked,
        WORKSPACE_SENTRY_INSTALL: unasked,
        SLACK_MANAGER_APP_INSTALL_URL: unasked,
        SLACK_MEMBER_TOKEN_CONNECT: () => Effect.succeed({ url }),
        WORKSPACE_BILLING_SETUP: unasked,
        WORKSPACE_BILLING_PORTAL: unasked,
      },
    ),
  );

  onTestFinished(() => port.close());

  await port
    .as({ sender: undefined, panel: true })
    [ACCOUNT_ASK_ACT_KIND.SLACK_MEMBER_TOKEN_CONNECT]({
      workspaceId: "11111111-1111-4111-8111-111111111111",
    });

  expect(opened).toEqual([[url, slackLanding]]);
});
