/** web-browser-client.ts -- the hosted contract's client for a page of the site, naming this deployment on every call. */

import { CLIENT_PLATFORM } from "@repo/features/client-identity";
import { type BrowserClient, browserClientNamed } from "@repo/features/contract/browser-client";
import { webDeploymentCommit } from "./app/web-sentry";

/** The hosted contract's client for this page, named as the web tab names itself: by the commit it was deployed from. */
export const browserClient: BrowserClient = browserClientNamed({
  platform: CLIENT_PLATFORM.WEB,
  version: webDeploymentCommit(),
});
