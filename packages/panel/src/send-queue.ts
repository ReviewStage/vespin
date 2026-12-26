import { useState } from "react";

export interface SendQueue {
  readonly after: (key: string, send: () => Promise<void>) => void;
}

function sendQueue(): SendQueue {
  const newest = new Map<string, Promise<void>>();

  return {
    after: (key, send) => {
      const before = newest.get(key) ?? Promise.resolve();
      newest.set(key, before.then(send));
    },
  };
}

export function useSendQueue(): SendQueue {
  const [queue] = useState(sendQueue);

  return queue;
}
