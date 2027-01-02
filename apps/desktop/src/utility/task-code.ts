import { serveTaskCode } from "@repo/host/task-code-worker";
import { Effect } from "effect";
import { scriptPort } from "./script-port";

Effect.runFork(serveTaskCode(scriptPort()));
