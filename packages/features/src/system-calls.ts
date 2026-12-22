export interface SystemCallsNative {
  readonly startCall: (callId: string, name: string) => Promise<boolean>;
  readonly setCallMuted: (callId: string, muted: boolean) => Promise<void>;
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
  readonly onRefused: (what: string, cause: unknown) => void;
}

interface SystemCall {
  readonly finish: (failed: boolean) => void;
}

export interface SystemCalls {
  readonly start: (onHeld: (held: boolean) => void) => Promise<SystemCall | undefined>;
  readonly setName: (name: string) => void;
  readonly connected: () => void;
  readonly setMicrophoneMuted: (muted: boolean) => void;
  readonly end: () => void;
  readonly finish: (failed: boolean) => void;
  readonly onMuted: (callId: string, muted: boolean) => void;
  readonly onHeld: (callId: string, held: boolean) => void;
  readonly onEnded: (callId: string) => void;
}

interface Standing {
  readonly id: string;
  readonly native: SystemCallsNative;
  readonly onHeld: (held: boolean) => void;
  taken: boolean;
  mutes: number;
}

export function systemCalls(name: string, seams: SystemCallsSeams): SystemCalls {
  let shownName = name;
  let standing: Standing | undefined;
  let ending: Promise<void> = Promise.resolve();

  const taken = () => (standing?.taken === true ? standing : undefined);

  const requestEnd = ({ id, native }: Standing) =>
    native.endCall(id).catch((cause: unknown) => {
      seams.onRefused("The system did not end the call", cause);
      native.reportCallEnded(id, false);
    });

  const requestMuted = (call: Standing, muted: boolean) => {
    call.mutes += 1;
    const asked = call.mutes;

    return call.native.setCallMuted(call.id, muted).catch((cause: unknown) => {
      seams.onRefused("The system did not mute the call", cause);

      if (standing === call && call.mutes === asked) seams.setMicrophoneMuted(muted);
    });
  };

  const finishCall = (call: Standing, failed: boolean) => {
    if (standing !== call) return;
    standing = undefined;

    if (call.taken) call.native.reportCallEnded(call.id, failed);
  };

  const take = async (call: Standing, before: Promise<void>) => {
    const { id, native } = call;
    await before;
    const askedName = shownName;

    try {
      call.taken = await native.startCall(id, askedName);
    } catch (cause) {
      seams.onRefused("The system did not take the call", cause);
    }

    if (standing !== call) return call.taken ? requestEnd(call) : undefined;

    if (!call.taken) {
      standing = undefined;

      return;
    }

    native.reportCallConnecting(id);

    if (shownName !== askedName) native.nameCall(id, shownName);

    if (seams.microphoneMuted()) void requestMuted(call, true);
  };

  const start = async (onHeld: (held: boolean) => void): Promise<SystemCall | undefined> => {
    const { native } = seams;

    if (native === undefined) return undefined;
    const call: Standing = { id: seams.newId(), native, onHeld, taken: false, mutes: 0 };
    standing = call;
    ending = take(call, ending);
    await ending;

    return call.taken ? { finish: (failed) => finishCall(call, failed) } : undefined;
  };

  return {
    start,
    setName: (next) => {
      if (next === shownName) return;
      shownName = next;
      const call = taken();
      call?.native.nameCall(call.id, next);
    },
    connected: () => {
      const call = taken();
      call?.native.reportCallConnected(call.id);
    },
    setMicrophoneMuted: (muted) => {
      const call = taken();

      if (call === undefined) return seams.setMicrophoneMuted(muted);
      void requestMuted(call, muted);
    },
    end: () => {
      const call = standing;
      standing = undefined;

      if (call?.taken) ending = requestEnd(call);
    },
    finish: (failed) => {
      if (standing !== undefined) finishCall(standing, failed);
    },
    onMuted: (callId, muted) => {
      if (standing?.id !== callId) return;
      standing.mutes += 1;
      seams.setMicrophoneMuted(muted);
    },
    onHeld: (callId, held) => {
      if (standing?.id === callId) standing.onHeld(held);
    },
    onEnded: (callId) => {
      if (standing?.id !== callId) return;
      standing = undefined;
      seams.end();
    },
  };
}
