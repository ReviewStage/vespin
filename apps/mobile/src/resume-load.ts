import { PRODUCT_SURFACE_EVENT } from "@repo/features/analytics";
import { useEffect } from "react";
import { appReturnsModule } from "./app-returns-module.js";
import { recordResume } from "./crash-reports.js";
import { useHostCount } from "./host/host-provider.js";
import { APP_BUILD } from "./installed-build.js";
import { watchResumeLoads } from "./resume-load-watch.js";
import { watchResumes } from "./resume-trace.js";

export function useResumeTrace(): void {
  useEffect(() => watchResumes(() => appReturnsModule.lastReturn(), recordResume), []);
}

export function useResumeLoadCount(): void {
  const count = useHostCount();

  useEffect(
    () =>
      watchResumeLoads(
        () => appReturnsModule.lastReturn(),
        (load) => count(PRODUCT_SURFACE_EVENT.RESUME_LOAD, { ...load, ...APP_BUILD }),
      ),
    [count],
  );
}
