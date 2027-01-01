import type { LiveFollowKind, LiveReadEvent, PortActResult } from "@repo/host/contract";

export function liveStreams<Kind extends LiveFollowKind>() {
  const open = new Set<(event: LiveReadEvent) => Promise<void>>();

  const follow = () => {
    const events = new TransformStream<LiveReadEvent, LiveReadEvent>();
    const writer = events.writable.getWriter();
    const reader = events.readable.getReader();
    const tell = (event: LiveReadEvent) => writer.write(event);
    open.add(tell);

    const stream: AsyncIteratorObject<LiveReadEvent, undefined, unknown> = {
      next: async () => {
        const read = await reader.read();

        return read.done ? { done: true, value: undefined } : { done: false, value: read.value };
      },
      return: async () => {
        open.delete(tell);

        return { done: true, value: undefined };
      },
      [Symbol.asyncIterator]: () => stream,
      [Symbol.asyncDispose]: async () => undefined,
    };

    // SAFETY: the window reads oRPC's stream as an async iterator alone, which this is.
    return stream as PortActResult<Kind>;
  };

  return { open, follow };
}
