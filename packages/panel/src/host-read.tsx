import { portTransport } from "@repo/host/client";
import type { InboxRowsSource } from "@repo/host/inbox-rows";
import { HostReadProvider } from "@repo/host/react";
import type { TaskListCollections } from "@repo/host/task-list-following";
import type { QueryClient } from "@tanstack/react-query";
import { Effect, Exit, Scope } from "effect";
import { type ReactNode, useEffect, useState } from "react";
import { PANEL_ACTS } from "./host-data.js";
import { appStateIn, onDocumentWritten } from "./use-app-state.js";

const NO_INBOX_ROWS: InboxRowsSource = {
  standing: () => undefined,
  messages: () => undefined,
  watch: () => () => undefined,
  moves: () => 0,
  row: () => undefined,
  threadsSaying: () => Promise.resolve(new Map()),
  wordsMoved: () => () => undefined,
};

function openTransport(client: QueryClient, taskList: TaskListCollections) {
  const scope = Scope.makeUnsafe();

  const transport = Effect.runSync(
    portTransport({
      acts: PANEL_ACTS,
      state: {
        snapshot: () => {
          const state = appStateIn(client);

          if (state === undefined) throw new Error("A host read is made before the app state is.");

          return state;
        },
        subscribe: (heard) => onDocumentWritten(client, () => heard()),
        taskList,
      },
      inboxRows: NO_INBOX_ROWS,
      report: (message) => console.error(message),
    }).pipe(Scope.provide(scope)),
  );

  return { transport, close: () => Effect.runFork(Scope.close(scope, Exit.void)) };
}

export function PanelHostRead({
  client,
  taskList,
  children,
}: {
  client: QueryClient;
  taskList: TaskListCollections;
  children?: ReactNode;
}): React.JSX.Element {
  const [{ transport, close }] = useState(() => openTransport(client, taskList));

  useEffect(() => () => void close(), [close]);

  return <HostReadProvider transport={transport}>{children}</HostReadProvider>;
}
