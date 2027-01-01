export const LIVE_STEP = {
  CONNECTED: "connected",
  ANSWERED: "answered",
  DELIVERED: "delivered",
} as const;

export type LiveStep = (typeof LIVE_STEP)[keyof typeof LIVE_STEP];

const hearers = new Set<(step: LiveStep) => void>();

export function noteLiveStep(step: LiveStep): void {
  for (const heard of hearers) heard(step);
}

export function hearLiveSteps(heard: (step: LiveStep) => void): () => void {
  hearers.add(heard);

  return () => hearers.delete(heard);
}
