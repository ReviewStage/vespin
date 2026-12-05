export interface ServiceOptions {
  readonly transcripts: number;
  readonly streaming: number;
  readonly minMessages: number;
  readonly maxMessages: number;
  readonly inboxItems: number;
  readonly managerThreads: number;
}

export const SERVICE_SAYS = {
  READY: "ready",
  ANSWER: "answer",
  LOADED: "loaded",
} as const;

export const SERVICE_HEARS = {
  ASK: "ask",
  CANCEL: "cancel",
  LOAD: "load",
  COUNTS: "counts",
} as const;

export type ServiceMessage =
  | { readonly kind: typeof SERVICE_SAYS.READY; readonly followed: readonly string[] }
  | {
      readonly kind: typeof SERVICE_SAYS.ANSWER;
      readonly id: number;
      readonly status: number;
      readonly body: string;
    }
  | {
      readonly kind: typeof SERVICE_SAYS.LOADED;
      readonly counts: Readonly<Record<string, number>>;
      readonly messages: readonly number[];
    };

export type ServiceAsk =
  | { readonly kind: typeof SERVICE_HEARS.ASK; readonly id: number; readonly url: string }
  | { readonly kind: typeof SERVICE_HEARS.CANCEL; readonly id: number }
  | { readonly kind: typeof SERVICE_HEARS.LOAD; readonly on: boolean }
  | { readonly kind: typeof SERVICE_HEARS.COUNTS };
