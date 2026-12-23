import { QueryClient } from "@tanstack/react-query";
import { expect, test } from "vitest";
import { forgetAccountReads, QUERY_ROOT } from "./query-keys.js";

test("an account change forgets what the last account read and keeps what belongs to the device", async () => {
  const client = new QueryClient();
  const messages = [QUERY_ROOT.AGENT_MESSAGES, "agent-1", null, 0];
  const picture = [QUERY_ROOT.PICTURE, "agent-1", "picture-1"];
  const appState = [QUERY_ROOT.APP_STATE];
  const liveRead = ["workspaces"];

  for (const key of [messages, picture, appState, liveRead]) client.setQueryData(key, "held");

  await forgetAccountReads(client);

  expect(client.getQueryData(messages)).toBeUndefined();
  expect(client.getQueryData(picture)).toBeUndefined();
  expect(client.getQueryData(appState)).toBe("held");
  expect(client.getQueryData(liveRead)).toBe("held");
});
