import { request } from "node:http";
import { Data, Effect, Schema } from "effect";

const SMOLVM_PATH = { HEALTH: "/health" } as const;

const HTTP_OK = 200;

const SmolvmHealthSchema = Schema.Struct({
  status: Schema.String,
  version: Schema.String,
});

type SmolvmHealth = typeof SmolvmHealthSchema.Type;

const decodeHealth = Schema.decodeUnknownEffect(Schema.fromJsonString(SmolvmHealthSchema));

class SmolvmUnanswered extends Data.TaggedError("SmolvmUnanswered")<{
  readonly cause: unknown;
}> {}

const answered = (socket: string, path: string) =>
  Effect.callback<string, SmolvmUnanswered>((resume, signal) => {
    const sent = request({ socketPath: socket, path, method: "GET", signal }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("error", (cause) => resume(Effect.fail(new SmolvmUnanswered({ cause }))));
      response.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");

        resume(
          response.statusCode === HTTP_OK
            ? Effect.succeed(body)
            : Effect.fail(
                new SmolvmUnanswered({ cause: `${path} answered ${response.statusCode}` }),
              ),
        );
      });
    });

    sent.on("error", (cause) => resume(Effect.fail(new SmolvmUnanswered({ cause }))));
    sent.end();
  });

export const smolvmHealth = (socket: string): Effect.Effect<SmolvmHealth, SmolvmUnanswered> =>
  Effect.flatMap(answered(socket, SMOLVM_PATH.HEALTH), (body) =>
    Effect.mapError(decodeHealth(body), (cause) => new SmolvmUnanswered({ cause })),
  );
