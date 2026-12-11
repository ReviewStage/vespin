type OnAppActiveChanged = (listener: (active: boolean) => void) => () => void;

export interface FailedHostStart {
  readonly front: boolean;
  readonly onAppActiveChanged: OnAppActiveChanged;
  readonly shown: () => void;
  readonly retried: () => void;
}

export function failedHostStart({
  front,
  onAppActiveChanged,
  shown,
  retried,
}: FailedHostStart): () => void {
  if (front) {
    shown();

    return () => undefined;
  }

  let waiting = true;

  const stop = onAppActiveChanged((active) => {
    if (!active || !waiting) return;
    waiting = false;
    stop();
    retried();
  });

  return () => {
    waiting = false;
    stop();
  };
}
