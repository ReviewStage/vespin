import { runnerPicturesApp } from "@repo/service/agents/native-events/runner-pictures-app";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(runnerPicturesApp());
