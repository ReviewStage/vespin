import { runnerTranscriptsApp } from "@repo/service/agents/native-events/runner-transcripts-app";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(runnerTranscriptsApp());
