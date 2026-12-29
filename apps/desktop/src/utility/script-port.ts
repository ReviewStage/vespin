import { parentPort } from "node:worker_threads";
import type { WireBoundaryInput } from "@repo/wire";

interface ScriptPort<Answer> {
  readonly onMessage: (listener: (message: WireBoundaryInput) => void) => void;
  readonly postMessage: (message: Answer) => void;
}

export function scriptPort<Answer>(): ScriptPort<Answer> {
  if (parentPort !== null) {
    const thread = parentPort;

    return {
      onMessage: (listener) => void thread.on("message", listener),
      postMessage: (message) => thread.postMessage(message),
    };
  }

  const utility = process.parentPort;

  return {
    onMessage: (listener) => void utility.on("message", (event) => listener(event.data)),
    postMessage: (message) => utility.postMessage(message),
  };
}
