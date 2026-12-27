import { posix } from "node:path";
import type { InboxSandboxDoor } from "../agents/coder-host/inbox-image.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../agents/repository-sandbox-contract.js";

export function sandboxWith(files: Readonly<Record<string, Uint8Array>>): InboxSandboxDoor {
  const byPath = new Map(
    Object.entries(files).map(([path, bytes]) => [
      posix.resolve(REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT, path),
      bytes,
    ]),
  );

  return () =>
    Promise.resolve({
      checkout: REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT,
      readFile: ({ path }: { path: string }) => {
        const bytes = byPath.get(path);

        if (bytes === undefined) return Promise.resolve(null);

        return Promise.resolve(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(bytes);
              controller.close();
            },
          }),
        );
      },
    });
}
