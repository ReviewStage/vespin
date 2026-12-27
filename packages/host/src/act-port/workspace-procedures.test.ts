import { Effect } from "effect";
import { expect, onTestFinished, test } from "vitest";
import { WORKSPACE_ACT_KIND } from "../contract/index.js";
import { testActPort, workspaceProcedures } from "./testing.js";

test("connecting a workspace's service opens it with the landing its sign-in sheet closes at", async () => {
  const integrationLanding = "https://vespin.dev/integration-connected";

  const urls = {
    slack: "https://slack.com/oauth/v2/authorize",
    sentry: "https://sentry.io/sentry-apps/vespin/external-install/",
    linear: "https://linear.app/oauth/authorize",
  };

  const opened: (string | undefined)[][] = [];
  const unasked = () => Effect.die("only the workspace's services are connected");

  const port = testActPort<undefined>(
    workspaceProcedures(
      {
        openExternal: async (address, landing) => {
          opened.push([address, landing]);
        },
        integrationLanding,
      },
      {
        WORKSPACE_SLACK_BOT_INSTALL: () => Effect.succeed(urls.slack),
        WORKSPACE_SENTRY_INSTALL: () => Effect.succeed(urls.sentry),
        WORKSPACE_LINEAR_INSTALL: () => Effect.succeed(urls.linear),
        WORKSPACE_GITHUB_CONNECT: unasked,
        SLACK_MANAGER_APP_INSTALL_URL: unasked,
        SLACK_MEMBER_TOKEN_CONNECT: unasked,
        WORKSPACE_BILLING_SETUP: unasked,
        WORKSPACE_BILLING_PORTAL: unasked,
      },
    ),
  );

  onTestFinished(() => port.close());

  const acts = port.as({ sender: undefined, panel: true });
  const asked = { workspaceId: "11111111-1111-4111-8111-111111111111" };
  await acts[WORKSPACE_ACT_KIND.WORKSPACE_SLACK_BOT_INSTALL](asked);
  await acts[WORKSPACE_ACT_KIND.WORKSPACE_SENTRY_INSTALL](asked);
  await acts[WORKSPACE_ACT_KIND.WORKSPACE_LINEAR_INSTALL](asked);

  expect(opened).toEqual([
    [urls.slack, integrationLanding],
    [urls.sentry, integrationLanding],
    [urls.linear, integrationLanding],
  ]);
});
