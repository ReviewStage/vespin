(() => {
  const controller = new AbortController();

  const answer = fetch("/api/auth/get-session", {
    credentials: "same-origin",
    signal: controller.signal,
  });

  answer.catch(() => undefined);
  Object.defineProperty(window, "vespinBootSession", {
    value: { answer, controller },
    configurable: true,
  });
})();
