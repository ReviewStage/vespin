import { transcriptSecretScrubApp } from "@repo/service/maintenance/transcript-secret-scrub-app";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(transcriptSecretScrubApp());
