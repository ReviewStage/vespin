// @vitest-environment jsdom
import { expect, test, vi } from "vitest";

const PROJECT_KEY = "phc_site_stored_visit_test";
const CODE = "d".repeat(64);

const flagRequests = vi.hoisted(() => {
  const bodies: string[] = [];
  Reflect.deleteProperty(globalThis, "CompressionStream");
  globalThis.fetch = async (input, init) => {
    if (String(input).includes("/k7x2/flags/")) {
      const posted = await new Response(init?.body).text();
      const packed = new URLSearchParams(posted).get("data");
      bodies.push(packed === null ? posted : Buffer.from(packed, "base64").toString("utf8"));
    }

    return Response.json({});
  };

  return bodies;
});

test("a first visit stored before addresses were masked is scrubbed before its flags are asked for", async () => {
  localStorage.setItem(
    `ph_${PROJECT_KEY}_posthog`,
    JSON.stringify({
      distinct_id: "visitor-1",
      $initial_person_info: {
        r: "$direct",
        u: `https://vespin.dev/?code=${CODE}&utm_source=hn`,
      },
    }),
  );
  vi.stubEnv("VITE_POSTHOG_PROJECT_API_KEY", PROJECT_KEY);
  vi.stubGlobal("WEB_DEPLOYMENT", "production");
  Reflect.set(window, "_POSTHOG_REMOTE_CONFIG", {
    [PROJECT_KEY]: { config: { hasFeatureFlags: true } },
  });
  const { startSiteAnalytics } = await import("../src/analytics");
  startSiteAnalytics();
  await vi.waitFor(() => expect(flagRequests.length).toBeGreaterThan(0), 5_000);
  vi.unstubAllEnvs();
  expect(flagRequests.join()).toContain(
    '"$initial_current_url":"https://vespin.dev/?utm_source=hn"',
  );
  expect(flagRequests.join()).not.toContain(CODE);
});
