import { CLIENT_PLATFORM } from "@repo/features/client-identity";
import { type BrowserClient, browserClientNamed } from "@repo/features/contract/browser-client";
import { webDeploymentCommit } from "./app/web-sentry";

export const browserClient: BrowserClient = browserClientNamed({
  platform: CLIENT_PLATFORM.WEB,
  version: webDeploymentCommit(),
});
