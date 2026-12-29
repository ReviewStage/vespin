import type { ActPortClient, PlatformPortActKind } from "../contract/index.js";
import { PLATFORM_PORT_ACT_KIND } from "../contract/index.js";
import { actPortFor, type PlatformActProcedures } from "./base.js";

type PlatformClient = Pick<ActPortClient, PlatformPortActKind>;

export function forwardedPlatformProcedures<Sender>(
  platformOf: (sender: Sender) => PlatformClient | undefined,
): PlatformActProcedures<Sender> {
  const port = actPortFor<Sender>();
  const procedures: Partial<PlatformActProcedures<Sender>> = {};

  for (const kind of Object.values(PLATFORM_PORT_ACT_KIND)) {
    Object.assign(procedures, {
      [kind]: port[kind].handler(({ input, context, errors, signal }) => {
        const platform = platformOf(context.actor.sender);

        if (platform === undefined) throw errors.REFUSED();

        // SAFETY: one contract declares this kind on both ports, so its input here is its input there.
        const forward = platform[kind] as (
          asked: typeof input,
          options: { readonly signal: AbortSignal | undefined },
        ) => Promise<never>;

        return forward(input, { signal });
      }),
    });
  }

  // SAFETY: the loop above gave every platform kind its procedure.
  return procedures as PlatformActProcedures<Sender>;
}
