export const EARLY_SESSION = {
  PATH: "/api/auth/get-session",
  HELD_MS: 5000,
  FIXTURE_PARAMETER: "fixture",
} as const;

const SESSION_URL = new URL(EARLY_SESSION.PATH, location.origin).href;

interface HeldSession {
  readonly answer: Promise<Response>;
  readonly controller: AbortController;
}

declare global {
  interface Window {
    vespinBootSession?: HeldSession;
  }
}

let held: HeldSession | undefined;

function fixtureAsked(): boolean {
  return (
    import.meta.env.DEV && new URLSearchParams(location.search).has(EARLY_SESSION.FIXTURE_PARAMETER)
  );
}

function takenSession(input: RequestInfo | URL, init: RequestInit | undefined) {
  const taken = held;
  const method = (init?.method ?? "GET").toUpperCase();
  const asked = method === "GET" && String(input) === SESSION_URL && !init?.signal?.aborted;

  if (taken === undefined || !asked) return undefined;
  held = undefined;

  return taken;
}

function abortWhen(signal: AbortSignal | null | undefined, taken: HeldSession): void {
  signal?.addEventListener("abort", () => taken.controller.abort(signal.reason), { once: true });
}

function takenBootAsk(): HeldSession | undefined {
  const booted = window.vespinBootSession;

  delete window.vespinBootSession;

  return booted;
}

function askedNow(): HeldSession {
  const controller = new AbortController();

  return {
    answer: fetch(SESSION_URL, { credentials: "same-origin", signal: controller.signal }),
    controller,
  };
}

export function askSessionEarly(): void {
  const booted = takenBootAsk();

  if (fixtureAsked()) {
    booted?.controller.abort();

    return;
  }

  const asked = booted ?? askedNow();

  asked.answer.catch(() => undefined);
  held = asked;
  setTimeout(() => {
    if (held !== asked) return;
    held = undefined;
    asked.controller.abort();
  }, EARLY_SESSION.HELD_MS);
}

export const fetchTakingEarlySession: typeof fetch = (input, init) => {
  const taken = takenSession(input, init);

  if (taken === undefined) return fetch(input, init);
  abortWhen(init?.signal, taken);

  return taken.answer.catch(() => fetch(input, init));
};
