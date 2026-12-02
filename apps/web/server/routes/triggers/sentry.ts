import { triggerIngressApp } from "@repo/service/triggers/trigger-ingress-app";
import { routeFromHttpRouter } from "../../route-effect.js";

/**
 * Our Sentry integration's webhook, which Sentry delivers issue alerts,
 * new issues, and uninstalls to. The logic lives in
 * `packages/service/src/triggers/trigger-ingress-app.ts`.
 */
export default routeFromHttpRouter(triggerIngressApp());
