const EARLY_SESSION = {
  PATH: "/api/auth/get-session",
  HELD_MS: 5000,
  FIXTURE_PARAMETER: "fixture",
} as const;

const SESSION_URL = new URL(EARLY_SESSION.PATH, location.origin).href;

interface HeldSession {
  readonly answer: Promise<Response>;
  readonly controller: AbortController;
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

  if (taken === undefined || method !== "GET" || String(input) !== SESSION_URL) return undefined;
  held = undefined;

  return taken;
}

function abortWhen(signal: AbortSignal | null | undefined, taken: HeldSession): void {
  if (!signal) return;

  if (signal.aborted) {
    taken.controller.abort(signal.reason);

    return;
  }

  signal.addEventListener("abort", () => taken.controller.abort(signal.reason), { once: true });
}

export function askSessionEarly(): void {
  if (fixtureAsked()) return;

  const controller = new AbortController();

  const asked: HeldSession = {
    answer: fetch(SESSION_URL, { credentials: "same-origin", signal: controller.signal }),
    controller,
  };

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
