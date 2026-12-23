import { RUN_PROFILE } from "../../packages/host/src/app-state.ts";
import {
  LIVED_IN_SCENARIO,
  type LivedInScenarioName,
} from "../../packages/panel/src/tasks/lived-in-variant.ts";
import { loadPlaywright } from "../playwright.ts";
import {
  FIRST_LOAD_TIMEOUT_MS,
  type Playwright,
  type PlaywrightBrowser,
  READY_TIMEOUT_MS,
  serveWeb,
  waitForAppReady,
} from "./driver.ts";
import { WEB_ROOT, webFixtureUrl } from "./see-fixture.ts";
import { WIDE_FRAME } from "./viewport.ts";

const ASK = "Implement drag to reorder workspaces in the workspace picker on the left";

const REPLY_TIMEOUT_MS = 30_000;

async function scenarioProblems(
  browser: PlaywrightBrowser,
  base: string,
  scenario: LivedInScenarioName,
  first: boolean,
): Promise<readonly string[]> {
  const problems: string[] = [];
  const context = await browser.newContext({ viewport: WIDE_FRAME });

  try {
    const page = await context.newPage();

    page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
    page.on("crash", () => problems.push("the page crashed"));
    await page.goto(webFixtureUrl(base, RUN_PROFILE.LIVED_IN, { scenario }), {
      timeout: first ? FIRST_LOAD_TIMEOUT_MS : READY_TIMEOUT_MS,
    });
    await waitForAppReady(page, problems);
    await page.getByRole("textbox", {}).first().click({});
    await page.keyboard.type(ASK);
    await page.keyboard.press("Enter");
    await page.getByText("1 reply").first().waitFor({ timeout: REPLY_TIMEOUT_MS });
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
  } finally {
    await context.close();
  }

  return problems;
}

const playwright = loadPlaywright<Playwright>();
const web = await serveWeb(WEB_ROOT);
const browser = await playwright.chromium.launch();

try {
  let first = true;

  for (const scenario of Object.values(LIVED_IN_SCENARIO)) {
    const problems = await scenarioProblems(browser, web.base, scenario, first);

    first = false;

    if (problems.length === 0) {
      process.stdout.write(`ok: ${scenario} booted and the Chief of Staff answered\n`);
    } else {
      process.stderr.write(
        `error: ${scenario}:\n${problems.map((each) => `  ${each}`).join("\n")}\n`,
      );
      process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
  await web.stop();
}
