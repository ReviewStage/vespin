import { portTransport } from "@repo/host/client";
import type { ActPortClient, PortActKind } from "@repo/host/contract";
import type { InboxRowsSource } from "@repo/host/inbox-rows";
import { HostDataProvider, HostReadProvider } from "@repo/host/react";
import type { HostReadTransport } from "@repo/host/read-transport";
import type { TaskListCollections } from "@repo/host/task-list-following";
import type { QueryClient } from "@tanstack/react-query";
import { Effect, Scope } from "effect";
import { type ReactNode, useState } from "react";
import { type ActVariables, sendAct } from "./act.js";
import { streamFrom } from "./act-stream.js";
import { withSyncTelemetry } from "./sync-telemetry.js";
import { appStateIn, appStateReadsIn, onDocumentWritten } from "./use-app-state.js";

// SAFETY: each property sends the act it names, so this answers as the port's client does.
const PANEL_ACTS: ActPortClient = new Proxy({} as ActPortClient, {
  get: (_none, kind: PortActKind) => (variables: ActVariables<PortActKind>) =>
    sendAct(kind, variables),
});

const NO_INBOX_ROWS: InboxRowsSource = {
  standing: () => undefined,
  whole: () => undefined,
  messages: () => undefined,
  watch: () => () => undefined,
  moves: () => 0,
  row: () => undefined,
  threadsSaying: () => Promise.resolve(new Map()),
  wordsMoved: () => () => undefined,
};

function openTransport(client: QueryClient, taskList: TaskListCollections): HostReadTransport {
  const heldByReadsAlone = Scope.makeUnsafe();

  return Effect.runSync(
    portTransport({
      acts: PANEL_ACTS,
      state: {
        snapshot: () => appStateIn(client),
        subscribe: (heard) => onDocumentWritten(client, () => heard()),
        taskList,
      },
      inboxRows: NO_INBOX_ROWS,
      report: (message) => console.error(message),
    }).pipe(Scope.provide(heldByReadsAlone), withSyncTelemetry),
  );
}

export function PanelHostData({
  client,
  taskList,
  children,
}: {
  client: QueryClient;
  taskList: TaskListCollections;
  children?: ReactNode;
}): React.JSX.Element {
  const [transport] = useState(() => openTransport(client, taskList));

  return (
    <HostDataProvider
      client={client}
      acts={PANEL_ACTS}
      follows={streamFrom}
      appState={appStateReadsIn(client)}
      taskList={taskList}
    >
      <HostReadProvider transport={transport}>{children}</HostReadProvider>
    </HostDataProvider>
  );
}
