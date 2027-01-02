import type { Envelope, ProfileChunkItem } from "@sentry/core";
import { Predicate } from "effect";
import { scrubbedUrl } from "./sentry-addresses.js";

export const SENTRY_PROFILING = {
  profileSessionSampleRate: 0.1,
  profileLifecycle: "manual",
} as const;

const PROFILE_IDLE_MS = 10_000;

const PROFILE_ROTATE_MS = 25_000;

const IN_USE_EVENTS = ["pointerdown", "keydown", "wheel"] as const;

const PROFILED_THREAD = { "thread.id": "0", "thread.name": "main" } as const;

const PROFILE_CHUNK = "profile_chunk";

interface ProfiledScope {
  readonly getScopeData: () => {
    readonly contexts: { readonly profile?: object | undefined };
  };
}

interface ProfilerSdk {
  readonly uiProfiler: { readonly startProfiler: () => void; readonly stopProfiler: () => void };
  readonly getGlobalScope: () => ProfiledScope;
}

interface ProfiledSpan {
  readonly setAttributes: (attributes: Readonly<Record<string, string>>) => void;
}

export function profileWhileInUse({
  uiProfiler,
  getGlobalScope,
}: ProfilerSdk): (span: ProfiledSpan) => void {
  let lastInput = 0;
  let startedAt = 0;
  let profiling = false;
  let profilerId: string | undefined;

  const profilerIdNow = () => {
    const { profile } = getGlobalScope().getScopeData().contexts;

    return Predicate.hasProperty(profile, "profiler_id") && Predicate.isString(profile.profiler_id)
      ? profile.profiler_id
      : undefined;
  };

  const check = () => {
    const now = performance.now();

    if (now - lastInput >= PROFILE_IDLE_MS) {
      profiling = false;
      uiProfiler.stopProfiler();

      return;
    }

    if (now - startedAt >= PROFILE_ROTATE_MS) {
      uiProfiler.stopProfiler();
      uiProfiler.startProfiler();
      startedAt = now;
    }

    const untilIdle = PROFILE_IDLE_MS - (now - lastInput);
    const untilRotate = PROFILE_ROTATE_MS - (now - startedAt);

    setTimeout(check, Math.min(untilIdle, untilRotate));
  };

  const inUse = () => {
    lastInput = performance.now();

    if (profiling) return;

    profiling = true;
    startedAt = lastInput;
    uiProfiler.startProfiler();
    profilerId ??= profilerIdNow();
    setTimeout(check, PROFILE_IDLE_MS);
  };

  for (const type of IN_USE_EVENTS) {
    window.addEventListener(type, inUse, { capture: true, passive: true });
  }

  inUse();

  return (span) => {
    if (profilerId !== undefined) {
      span.setAttributes({ "sentry.profiler_id": profilerId, ...PROFILED_THREAD });
    }
  };
}

function isProfileChunk(item: Envelope[1][number]): item is ProfileChunkItem {
  return item[0].type === PROFILE_CHUNK;
}

export function scrubInlineScriptPageUrls([, items]: Envelope): void {
  for (const item of items) {
    if (!isProfileChunk(item)) continue;

    for (const frame of item[1].profile.frames) {
      if (frame.abs_path !== undefined) frame.abs_path = scrubbedUrl(frame.abs_path);
    }
  }
}
