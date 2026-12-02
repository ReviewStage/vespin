import { CLIENT_PLATFORM, clientHeaders } from "@repo/features/client-identity";
import { FAKE_GATEWAY_CATALOG } from "@repo/service/testing/model-catalog-fake";
import { expect, test } from "../support/signed-in.js";

test("a signed-in member's session is read as theirs", async ({ context, signedIn }) => {
  const session = await context.request.get("/api/auth/get-session");

  expect(session.ok()).toBe(true);
  expect(await session.json()).toMatchObject({
    user: { id: signedIn.userId, email: signedIn.email },
  });

  const models = await context.request.get("/api/models", {
    headers: clientHeaders({ platform: CLIENT_PLATFORM.WEB, version: "e2e" }),
  });

  expect(models.ok(), await models.text()).toBe(true);
  expect(await models.json()).toMatchObject({
    models: FAKE_GATEWAY_CATALOG.data.map(({ id }) => expect.objectContaining({ id })),
  });
});
