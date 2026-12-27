import { runShellWorker, workerLine } from "@repo/host/shell-client";

runShellWorker(workerLine(globalThis));
