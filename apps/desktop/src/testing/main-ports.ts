import { MessageChannel, type MessagePort } from "node:worker_threads";
import type { HostPort } from "../host/window-line";

interface Carried {
  readonly data: unknown;
  readonly ports: readonly MessagePort[];
}

const carriedBy = new WeakMap<HostPort, MessagePort>();

function mainPort(port: MessagePort): HostPort {
  const like: HostPort = {
    postMessage: (data, ports = []) => {
      // SAFETY: a test hands over only ports this module made.
      const moved = ports.flatMap((each) => carriedBy.get(each as HostPort) ?? []);
      port.postMessage({ data, ports: moved } satisfies Carried, moved);
    },
    start: () => port.start(),
    close: () => port.close(),
    on: (event: "message" | "close", listener: (heard: never) => void) => {
      if (event === "close") {
        // SAFETY: a "close" listener takes no argument.
        port.on("close", () => listener(undefined as never));

        return;
      }

      port.on("message", ({ data, ports }: Carried) =>
        // SAFETY: a "message" listener takes the event this builds, as Electron's own port hands over.
        listener({ data, ports: ports.map(mainPort) } as never),
      );
    },
  };

  carriedBy.set(like, port);

  return like;
}

export function mainChannel() {
  const { port1, port2 } = new MessageChannel();

  return { port1: mainPort(port1), port2: mainPort(port2) };
}
