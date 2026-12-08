export const HOST_UNREACHED = {
  OFFLINE: "the machine is offline",
  NO_ANSWER: "the machine did not answer in time",
} as const;

const UNREACHED_WORDS: readonly string[] = Object.values(HOST_UNREACHED);

export function saysHostUnreached(detail: string): boolean {
  return UNREACHED_WORDS.some((words) => detail.includes(words));
}
