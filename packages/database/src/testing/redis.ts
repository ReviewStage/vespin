import { once } from "node:events";
import { type AddressInfo, createServer } from "node:net";
import { createClient, ErrorReply } from "@redis/client";
import {
  errors,
  type Requester,
  Redis as UpstashRedis,
  type UpstashRequest,
  type UpstashResponse,
} from "@upstash/redis";
import { Array as Arr, Effect, Layer } from "effect";
import { ValkeyServer } from "valkey-wasm";
import { Redis, redisOver } from "../core/redis.js";

const LOOPBACK = "127.0.0.1";

const UPSTASH_SCRIPT_FLAGS = /^#!lua flags=allow-key-locking\n/;

type Command = readonly (string | number | boolean)[];

type Reply = string | number | null | ErrorReply | Reply[];

type Send = (command: Command) => Promise<Reply>;

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, LOOPBACK);
  await once(probe, "listening");
  // SAFETY: a server listening on a TCP port answers its address as an object.
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, "close");

  return port;
}

const answerOf = (reply: Reply): UpstashResponse<Reply> =>
  reply instanceof ErrorReply ? { error: reply.message } : { result: reply };

async function answered(reply: Promise<Reply>): Promise<UpstashResponse<Reply>> {
  try {
    return answerOf(await reply);
  } catch (error) {
    if (error instanceof ErrorReply) return answerOf(error);
    throw error;
  }
}

async function transacted(send: Send, commands: readonly Command[]) {
  const sent = [["MULTI"], ...commands, ["EXEC"]].map(send);
  const replies = (await Promise.all(sent)).at(-1);

  return Arr.isArray(replies) ? replies.map(answerOf) : [];
}

async function ran(send: Send, command: Command) {
  const answer = await answered(send(command));

  if (answer.error !== undefined) {
    throw new errors.UpstashError(`${answer.error}, command was: ${JSON.stringify(command)}`);
  }

  return answer;
}

function requesterOver(send: Send): Requester {
  const request = ({ path, body }: UpstashRequest) => {
    // SAFETY: the client sends a list of commands to these two paths and one command to any other.
    const commands = (path?.length ? body : [body]) as [Command, ...Command[]];

    switch (path?.[0]) {
      case "pipeline":
        return Promise.all(commands.map((command) => answered(send(command))));
      case "multi-exec":
        return transacted(send, commands);
      default:
        return ran(send, commands[0]);
    }
  };

  // SAFETY: the client names each command's result type itself and reads a list from the two list paths.
  return { request: request as Requester["request"] };
}

async function openTestRedis() {
  const port = await freePort();
  const server = await new ValkeyServer({ host: LOOPBACK, port }).start();
  const client = createClient({ url: `redis://${LOOPBACK}:${port}`, RESP: 2 });
  await client.connect();

  const send: Send = (command) =>
    client.sendCommand<Reply>(
      command.map((part) => String(part).replace(UPSTASH_SCRIPT_FLAGS, "")),
    );

  return {
    redis: redisOver(new UpstashRedis(requesterOver(send))),
    close: async () => {
      client.destroy();
      await server.stop();
    },
  };
}

export const testRedis: Layer.Layer<Redis> = Layer.effect(
  Redis,
  Effect.map(
    Effect.acquireRelease(Effect.promise(openTestRedis), ({ close }) => Effect.promise(close)),
    ({ redis }) => redis,
  ),
);
