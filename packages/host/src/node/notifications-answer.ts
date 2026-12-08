import { NOTIFICATIONS_STATUS, type NotificationsStatus } from "@repo/settings/settings-controls";
import type { UnparsedWireValue } from "@repo/wire";
import { jsonStateFile } from "./json-state-file.js";

const NOTIFICATIONS_ANSWER_FILE = "notifications-answer.json";

const MACOS_ANSWERS = [NOTIFICATIONS_STATUS.ON, NOTIFICATIONS_STATUS.OFF] as const;

type MacosAnswer = (typeof MACOS_ANSWERS)[number];

function macosAnswerOf(value: UnparsedWireValue): MacosAnswer | undefined {
  return MACOS_ANSWERS.find((answer) => answer === value);
}

interface KeptNotificationsAnswer {
  readonly status: () => NotificationsStatus;
  readonly answered: (status: NotificationsStatus) => void;
}

export function keptNotificationsAnswer(options: {
  directory: () => string;
  report?: (message: string) => void;
}): KeptNotificationsAnswer {
  const file = jsonStateFile<{ status: MacosAnswer }>({
    directory: options.directory,
    fileName: NOTIFICATIONS_ANSWER_FILE,
    read: (record) => {
      const status = macosAnswerOf(record.status);

      return status === undefined ? undefined : { status };
    },
    write: (kept) => kept,
    ...(options.report === undefined ? undefined : { report: options.report }),
  });

  const status = () => file.read()?.status ?? NOTIFICATIONS_STATUS.UNKNOWN;

  return {
    status,
    answered: (answered) => {
      const kept = macosAnswerOf(answered);

      if (kept === undefined || kept === status()) return;
      file.update(() => ({ status: kept }));
    },
  };
}
