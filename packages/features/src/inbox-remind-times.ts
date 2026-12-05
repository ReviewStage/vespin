import { dateChipText, readerZone } from "./date-mention.js";

const MORNING_HOUR = 9;

const HOUR_MS = 60 * 60 * 1000;

export const REMIND_WORDS = {
  REMIND_ME: "Remind me",
  ABOUT_THIS: "Remind me about this",
  CHANGE: "Change reminder",
  REMOVE: "Remove reminder",
  IN_AN_HOUR: "In 1 hour",
  TOMORROW: "Tomorrow",
  NEXT_WEEK: "Next week",
  PICK: "Pick a date and time…",
  CLEAR: "Remove reminder",
  CLEAR_ALL: "Remove reminders",
  CLEARED: "Reminders removed",
  SET: "Reminder set for",
  PAST: "Pick a time after now to be reminded",
  DUE: "Reminder",
} as const;

interface RemindTime {
  readonly label: string;
  readonly at: (now: number) => number;
  readonly steady: boolean;
}

function dayAt(now: number, days: number, hour: number): number {
  const day = new Date(now);
  day.setDate(day.getDate() + days);
  day.setHours(hour, 0, 0, 0);

  return day.getTime();
}

export const REMIND_TIMES: readonly RemindTime[] = [
  { label: REMIND_WORDS.IN_AN_HOUR, at: (now) => now + HOUR_MS, steady: false },
  { label: REMIND_WORDS.TOMORROW, at: (now) => dayAt(now, 1, MORNING_HOUR), steady: true },
  {
    label: REMIND_WORDS.NEXT_WEEK,
    steady: true,
    at: (now) => dayAt(now, (8 - new Date(now).getDay()) % 7 || 7, MORNING_HOUR),
  },
];

export function remindPickOpensAt(now: number): number {
  return dayAt(now, 1, MORNING_HOUR);
}

export function remindMoment(at: number): string {
  return `${new Date(at).toISOString().slice(0, 16)}+00:00`;
}

export function remindWords(at: number, now: number): string {
  return dateChipText({ start: remindMoment(at) }, now, readerZone());
}
