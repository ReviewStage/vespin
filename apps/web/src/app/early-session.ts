const EARLY_SESSION = {
  PATH: "/api/auth/get-session",
  HELD_MS: 5000,
  FIXTURE_PARAMETER: "fixture",
} as const;

const SESSION_URL = new URL(EARLY_SESSION.PATH, location.origin).href;

let held: Promise<Response> | undefined;

function fixtureAsked(): boolean {
  return (
    import.meta.env.DEV && new URLSearchParams(location.search).has(EARLY_SESSION.FIXTURE_PARAMETER)
  );
}

function sessionAskedEarly(): void {
  if (fixtureAsked()) return;
  const asked = fetch(SESSION_URL, { credentials: "same-origin" });
  asked.catch(() => undefined);
  held = asked;
  setTimeout(() => {
    if (held === asked) held = undefined;
  }, EARLY_SESSION.HELD_MS);
}

function takenSession(input: RequestInfo | URL, init: RequestInit | undefined) {
  const taken = held;
  const method = (init?.method ?? "GET").toUpperCase();

  if (taken === undefined || method !== "GET" || String(input) !== SESSION_URL) return undefined;
  held = undefined;

  return taken;
}

function abortedWith(signal: AbortSignal | null | undefined, answer: Promise<Response>) {
  if (!signal) return answer;

  return new Promise<Response>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);

      return;
    }

    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    answer.then(resolve, reject);
  });
}

export const fetchTakingEarlySession: typeof fetch = (input, init) => {
  const taken = takenSession(input, init);

  if (taken === undefined) return fetch(input, init);

  return abortedWith(
    init?.signal,
    taken.catch(() => fetch(input, init)),
  );
};

sessionAskedEarly();
