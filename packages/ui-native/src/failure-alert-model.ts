const TRY_AGAIN_SENTENCE = /\s+Try again\.$/;

export function failureAlertWords(message: string, hasRetry: boolean): string {
  return hasRetry ? message.replace(TRY_AGAIN_SENTENCE, "") : message;
}

export interface OfflineAlertGate {
  readonly shouldAlert: () => boolean;
  readonly reset: () => void;
}

export function createOfflineAlertGate(): OfflineAlertGate {
  let alerted = false;

  return {
    shouldAlert: () => {
      if (alerted) return false;
      alerted = true;

      return true;
    },
    reset: () => {
      alerted = false;
    },
  };
}
