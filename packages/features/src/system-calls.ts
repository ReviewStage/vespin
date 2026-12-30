export interface SystemCallsNative {
  readonly startCall: (callId: string, name: string) => Promise<boolean>;
  readonly setCallMuted: (callId: string, muted: boolean) => Promise<void>;
  readonly finishCallMute: (actionId: string, performed: boolean) => void;
  readonly endCall: (callId: string) => Promise<void>;
  readonly nameCall: (callId: string, name: string) => void;
  readonly reportCallConnecting: (callId: string) => void;
  readonly reportCallConnected: (callId: string) => void;
  readonly reportCallEnded: (callId: string, failed: boolean) => void;
}

export interface SystemCallsSeams {
  readonly native: SystemCallsNative | undefined;
  readonly newId: () => string;
  readonly microphoneMuted: () => boolean;
  readonly setMicrophoneMuted: (muted: boolean) => void;
  readonly end: () => void;
  readonly onAppOwned: (appOwned: boolean) => void;
  readonly onRefused: (what: string, cause: unknown) => void;
}

export const SYSTEM_CALL = {
  TAKEN: "taken",
  NOT_OFFERED: "not-offered",
  REFUSED: "refused",
} as const;

type SystemCallAnswer =
  | { readonly system: typeof SYSTEM_CALL.TAKEN | typeof SYSTEM_CALL.NOT_OFFERED }
  | { readonly system: typeof SYSTEM_CALL.REFUSED; readonly cause: unknown };

interface SystemCall {
  readonly start: () => Promise<SystemCallAnswer>;
  readonly finish: (failed: boolean) => void;
}

export interface SystemCalls {
  readonly begin: () => SystemCall;
  readonly setName: (name: string) => void;
  readonly connected: () => void;
  readonly setMicrophoneMuted: (muted: boolean) => void;
  readonly end: () => void;
  readonly leave: () => void;
  readonly finish: (failed: boolean) => void;
  readonly onMuted: (callId: string, muted: boolean, actionId: string) => void;
  readonly onEnded: (callId: string) => void;
}

interface Standing {
  readonly id: string;
  taken: boolean;
}

const HUNG_UP: SystemCallAnswer = {
  system: SYSTEM_CALL.REFUSED,
  cause: { code: "hung-up" },
};

export function systemCalls(name: string, seams: SystemCallsSeams): SystemCalls {
  const { native } = seams;
  let shownName = name;
  let standing: Standing | undefined;
  let ending: Promise<void> = Promise.resolve();

  const withTaken = (act: (native: SystemCallsNative, call: Standing) => void) => {
    if (native === undefined || standing?.taken !== true) return false;
    act(native, standing);

    return true;
  };

  const requestEnd = (phone: SystemCallsNative, call: Standing) =>
    phone.endCall(call.id).catch((cause: unknown) => {
      seams.onRefused("The system did not end the call", cause);
      phone.reportCallEnded(call.id, false);

      if (standing !== call) return;
      standing = undefined;
      seams.end();
    });

  const endTaken = (phone: SystemCallsNative, call: Standing) => {
    ending = requestEnd(phone, call);
  };

  const requestMuted = (phone: SystemCallsNative, { id }: Standing, muted: boolean) => {
    phone
      .setCallMuted(id, muted)
      .catch((cause: unknown) => seams.onRefused("The system did not mute the call", cause));
  };

  const notOffered = (call: Standing): SystemCallAnswer => {
    if (standing === call) seams.onAppOwned(true);

    return { system: SYSTEM_CALL.NOT_OFFERED };
  };

  const take = async (
    phone: SystemCallsNative,
    call: Standing,
    before: Promise<void>,
  ): Promise<SystemCallAnswer> => {
    await before;

    if (standing !== call) return HUNG_UP;
    const askedName = shownName;

    try {
      call.taken = await phone.startCall(call.id, askedName);
    } catch (cause) {
      seams.onRefused("The system did not take the call", cause);

      return { system: SYSTEM_CALL.REFUSED, cause };
    }

    if (standing !== call) {
      if (call.taken) await requestEnd(phone, call);

      return HUNG_UP;
    }

    if (!call.taken) return notOffered(call);
    phone.reportCallConnecting(call.id);

    if (shownName !== askedName) phone.nameCall(call.id, shownName);

    if (seams.microphoneMuted()) requestMuted(phone, call, true);

    return { system: SYSTEM_CALL.TAKEN };
  };

  const finishCall = (call: Standing, failed: boolean) => {
    if (standing !== call) return;
    withTaken((phone, { id }) => phone.reportCallEnded(id, failed));
    standing = undefined;
  };

  const leave = () => {
    const call = standing;
    standing = undefined;

    if (native !== undefined && call?.taken) endTaken(native, call);
  };

  return {
    begin: () => {
      const call: Standing = { id: seams.newId(), taken: false };
      standing = call;
      seams.onAppOwned(false);

      return {
        start: async () => {
          if (native === undefined) return notOffered(call);
          const taking = take(native, call, ending);
          ending = taking.then(() => undefined);

          return taking;
        },
        finish: (failed) => finishCall(call, failed),
      };
    },
    setName: (next) => {
      if (next === shownName) return;
      shownName = next;
      withTaken((phone, { id }) => phone.nameCall(id, next));
    },
    connected: () => {
      withTaken((phone, { id }) => phone.reportCallConnected(id));
    },
    setMicrophoneMuted: (muted) => {
      if (!withTaken((phone, call) => requestMuted(phone, call, muted)))
        seams.setMicrophoneMuted(muted);
    },
    end: () => {
      if (withTaken(endTaken)) return;
      standing = undefined;
      seams.end();
    },
    leave,
    finish: (failed) => {
      if (standing !== undefined) finishCall(standing, failed);
    },
    onMuted: (callId, muted, actionId) => {
      const stands = standing?.id === callId;

      if (stands) seams.setMicrophoneMuted(muted);
      native?.finishCallMute(actionId, stands && seams.microphoneMuted() === muted);
    },
    onEnded: (callId) => {
      if (standing?.id !== callId) return;
      standing = undefined;
      seams.end();
    },
  };
}
