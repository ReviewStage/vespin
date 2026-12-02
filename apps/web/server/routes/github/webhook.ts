import { githubWebhookApp } from "@repo/service/github/github-webhook-app";
import { nativeAgents } from "../../native-agents.js";
import { routeFromHttpRouter } from "../../route-effect.js";

/**
 * Our GitHub App's webhook, which GitHub delivers pull request and
 * check events to. The logic lives in `packages/service/src/github/github-webhook-app.ts`.
 */
export default routeFromHttpRouter(githubWebhookApp(), nativeAgents);
