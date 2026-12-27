import { SERVER_ROW, type ServerRow } from "@repo/features/agent-servers-model";
import { INTEGRATION_STATUS_WORDS } from "@repo/features/integration-status-words";
import {
  INTEGRATION_PURPOSE,
  INTEGRATION_STATUS,
  type IntegrationProvider,
} from "@repo/features/integration-wire";
import { andList } from "@repo/features/words";
import type { ConnectionLine } from "@repo/ui-native";
import type { IntegrationStatuses } from "./use-integration-statuses.js";

type Statuses = Pick<IntegrationStatuses, "statusOf">;

export function rowLines(row: ServerRow, refusal: string | undefined): readonly ConnectionLine[] {
  const purpose = INTEGRATION_PURPOSE[row.provider];

  const standing: ConnectionLine | undefined =
    row.problem !== undefined
      ? { text: row.problem, problem: true }
      : row.note !== undefined
        ? { text: row.note }
        : row.kind === SERVER_ROW.RECONNECT
          ? { text: INTEGRATION_STATUS_WORDS[INTEGRATION_STATUS.EXPIRED], problem: true }
          : row.kind === SERVER_ROW.CONNECT && purpose !== undefined
            ? { text: purpose }
            : undefined;

  return [
    ...(standing === undefined ? [] : [standing]),
    ...(row.said === undefined ? [] : [{ text: row.said }]),
    ...(refusal === undefined ? [] : [{ text: refusal, problem: true }]),
  ];
}

export function heldRows(rows: readonly ServerRow[], statuses: Statuses): readonly ServerRow[] {
  return rows.filter((row) => {
    const status = statuses.statusOf(row.connection);

    return status === INTEGRATION_STATUS.CONNECTED || status === INTEGRATION_STATUS.EXPIRED;
  });
}

export function appLines(
  provider: IntegrationProvider,
  rows: readonly ServerRow[],
  statuses: Statuses,
  refusals: ReadonlyMap<string, string>,
): readonly ConnectionLine[] {
  const held = heldRows(rows, statuses);
  const names = held.flatMap((row) => row.accountName ?? []);

  const needing = held.find(
    (row) =>
      row.problem !== undefined || row.note !== undefined || row.kind === SERVER_ROW.RECONNECT,
  );

  const owner = held.length > 1 ? needing?.accountName : undefined;
  const purpose = INTEGRATION_PURPOSE[provider];

  const standing =
    needing === undefined
      ? purpose === undefined
        ? []
        : [{ text: purpose }]
      : rowLines(needing, undefined).map((line, at) =>
          at === 0 && owner !== undefined ? { ...line, text: `${owner}: ${line.text}` } : line,
        );

  const refused = rows.flatMap((row) => {
    const text = refusals.get(row.connection);

    return text === undefined ? [] : [{ text, problem: true }];
  });

  return [...(names.length === 0 ? [] : [{ text: andList(names) }]), ...standing, ...refused];
}
