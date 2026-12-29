import { expect, it } from "vitest";
import { INTEGRATION_PROVIDER } from "./integration-wire.js";
import { workspaceServiceManage } from "./workspace-services.js";

it("opens the connected Sentry organization's own settings, and none where its name is unknown", () => {
  expect(
    workspaceServiceManage(INTEGRATION_PROVIDER.SENTRY, { id: "1", name: "acme labs" }),
  ).toEqual({
    label: "Manage in Sentry",
    url: "https://sentry.io/settings/acme%20labs/integrations/",
  });

  expect(
    workspaceServiceManage(INTEGRATION_PROVIDER.SENTRY, { id: "1", name: undefined }),
  ).toBeUndefined();
});
