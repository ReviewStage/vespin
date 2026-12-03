import { metronomeWebhookApp } from "@repo/service/billing/metronome-webhook-app";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(metronomeWebhookApp());
