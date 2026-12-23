import { InstaboxError, Sandbox, type SandboxUsage } from "@insforge/instabox-sdk";
import { cutText } from "@repo/wire";
import { Data, Effect, Layer } from "effect";
import { errorWords } from "../refusal.js";
import { SANDBOX_CALL, type SandboxError, SandboxUnavailable } from "../vocabulary.js";
import { InstaboxUsage, type InstaboxUsageService, type InstaboxUsageWindow } from "./usage.js";

const NOT_FOUND_STATUS = 404;

const NOT_FOUND_CODE = "not_found";

const DETAIL_CHARS = 300;

const TOKEN_LIKE = /[A-Za-z0-9._~+-]{20,}=*/gu;

const INSTABOX_ACTIVE_STATE = {
  CREATING: "creating",
  STARTING: "starting",
  RUNNING: "running",
  RESUMING: "resuming",
} as const;

const ACTIVE_STATES: ReadonlySet<string> = new Set(Object.values(INSTABOX_ACTIVE_STATE));

class UsageUnread extends Data.TaggedError("UsageUnread")<{
  readonly gone: boolean;
  readonly detail: string;
}> {}

function said(text: string): string {
  return cutText(text.replace(TOKEN_LIKE, "[redacted]").replace(/\s+/gu, " ").trim(), DETAIL_CHARS);
}

function isNotFound(cause: unknown): boolean {
  return (
    cause instanceof InstaboxError &&
    (cause.status === NOT_FOUND_STATUS || cause.code === NOT_FOUND_CODE)
  );
}

function unreadOf(cause: unknown): UsageUnread {
  return new UsageUnread({
    gone: isNotFound(cause),
    detail: said(errorWords(cause)),
  });
}

function unavailableOf(unread: UsageUnread): SandboxError {
  return new SandboxUnavailable({ call: SANDBOX_CALL.GET, detail: unread.detail });
}

function windowOf(usage: SandboxUsage): InstaboxUsageWindow {
  return {
    from: usage.from,
    to: usage.to,
    runningSeconds: usage.runningSeconds,
    vcpuSeconds: usage.vcpuSeconds,
    memGiBSeconds: usage.memGiBSeconds,
    diskGiBSeconds: usage.diskGiBSeconds,
    egressBytes: usage.egressBytes,
    gpuSeconds: usage.gpuSeconds,
    gpuUsd: usage.gpuUSD,
  };
}

function asked<A>(run: () => Promise<A>): Effect.Effect<A, UsageUnread> {
  return Effect.tryPromise({ try: run, catch: unreadOf }).pipe(
    Effect.withSpan("web/instaboxUsage"),
  );
}

function usageOf(
  sandboxId: string,
  window: { readonly from: Date; readonly to: Date },
): Effect.Effect<InstaboxUsageWindow | undefined, SandboxError> {
  return asked(() => Sandbox.getUsage(sandboxId, { from: window.from, to: window.to })).pipe(
    Effect.map(windowOf),
    Effect.catchIf(
      (unread) => unread.gone,
      () => Effect.succeed<InstaboxUsageWindow | undefined>(undefined),
    ),
    Effect.mapError(unavailableOf),
  );
}

function isActive(sandboxId: string): Effect.Effect<boolean, SandboxError> {
  return asked(async () => {
    const sandbox = await Sandbox.connect(sandboxId, { resume: false });
    const info = await sandbox.getInfo();

    return ACTIVE_STATES.has(info.state);
  }).pipe(
    Effect.catchIf(
      (unread) => unread.gone,
      () => Effect.succeed(false),
    ),
    Effect.mapError(unavailableOf),
  );
}

const instaboxUsage: InstaboxUsageService = { usageOf, isActive };

export const instaboxUsageLayer: Layer.Layer<InstaboxUsage> = Layer.succeed(
  InstaboxUsage,
  instaboxUsage,
);
