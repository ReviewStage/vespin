import { runWebHostWorker } from "@repo/host/web-host";
import { EARLY_SESSION } from "./early-session";

runWebHostWorker({
  end: {
    postMessage: (message, transfer = []) => globalThis.postMessage(message, { transfer }),
    addEventListener: (type, listener) => globalThis.addEventListener(type, listener),
    removeEventListener: (type, listener) => globalThis.removeEventListener(type, listener),
  },
  sessionPath: EARLY_SESSION.PATH,
  onUncaught: (listener) => {
    globalThis.addEventListener("error", (event) => {
      const cause = event.error ?? event.message;

      if (listener(cause).pageAwaitsStart) return;
      event.preventDefault();
      console.error(cause);
    });
    globalThis.addEventListener("unhandledrejection", (event) => listener(event.reason));
  },
});
