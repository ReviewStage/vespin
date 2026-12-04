import { PdfPages } from "@repo/ui/pdf-pages";
import type { PdfModule } from "./contract.js";

declare const PDF_WORKER: string | undefined;

function workerText(): string | undefined {
  try {
    // SAFETY: the bundler replaces this free identifier; a run that never
    // went through it has no such global, and reading one throws rather
    // than answering undefined.
    return PDF_WORKER;
  } catch {
    return undefined;
  }
}

let started: Worker | undefined;

function worker(): Worker | undefined {
  if (started !== undefined) return started;
  const text = workerText();

  if (text === undefined || text.length === 0) return undefined;
  const address = URL.createObjectURL(new Blob([text], { type: "text/javascript" }));

  try {
    started = new Worker(address, { type: "module", name: "pdf" });
  } catch {
    URL.revokeObjectURL(address);

    return undefined;
  }

  started.addEventListener("message", () => URL.revokeObjectURL(address), { once: true });

  return started;
}

export const pdf: PdfModule = { PdfPages, worker };
