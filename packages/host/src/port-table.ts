import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/message-port";
import { onError, os } from "@orpc/server";
import { RPCHandler } from "@orpc/server/message-port";
import type { ActPortCallContext, ActPortClient } from "./contract/index.js";
import { callTimedLink, type IpcTimed, workTimedHandling } from "./ipc-timing.js";

type Answered = object | string | number | boolean | null | undefined | void;

type PortAnswer = (input: never) => Answered;

type Answers<Table> = {
  readonly [Name in keyof Table]: PortAnswer;
};

export type PortTable<Table> = {
  readonly [Name in keyof Table]: Table[Name] extends () => infer Answer
    ? () => Promise<Awaited<Answer>>
    : Table[Name] extends (input: infer Input) => infer Answer
      ? (input: Input) => Promise<Awaited<Answer>>
      : never;
};

type TablePort = ConstructorParameters<typeof RPCLink>[0]["port"] & { readonly start: () => void };

export function servePortTable<Table extends Answers<Table>>(port: TablePort, table: Table): void {
  const router = Object.fromEntries(
    Object.entries<PortAnswer>(table).map(([name, answer]) => [
      name,
      // SAFETY: `PortTable` types each name's input as its own answer's, and both ends of a port are one build.
      os.handler(({ input }) => answer(input as never)),
    ]),
  );

  new RPCHandler(router, {
    ...workTimedHandling(),
    interceptors: [onError((error) => console.error("A call over a port failed.", error))],
  }).upgrade(port);
  port.start();
}

export function portTable<Table extends Answers<Table>>(
  port: TablePort,
  timed?: IpcTimed<keyof Table & string>,
): PortTable<Table> {
  const link = new RPCLink<Readonly<Record<never, never>>>({
    port,
    ...(timed === undefined ? undefined : callTimedLink(timed)),
  });

  port.start();

  return createORPCClient(link);
}

export function actPortClient(port: TablePort): ActPortClient {
  const link = new RPCLink<ActPortCallContext>({ port });
  port.start();

  return createORPCClient(link);
}

export function told(telling: Promise<unknown>): void {
  telling.catch((error) => console.error("What was told over a port was not heard.", error));
}
