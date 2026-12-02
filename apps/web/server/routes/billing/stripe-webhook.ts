import { stripeWebhookApp } from "@repo/service/billing/stripe-webhook-app";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(stripeWebhookApp());
