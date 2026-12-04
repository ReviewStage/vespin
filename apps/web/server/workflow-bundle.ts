import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BaseBuilder, getWorkflowQueueTrigger, type WorkflowManifest } from "@workflow/builders";
import { WORKFLOW_ID } from "./workflows/workflow-ids.js";

const WORKFLOW_BUNDLE_DIRECTORY = "dist-workflows";

const WORKFLOWS_DIRECTORY = join("server", "workflows");

const WORKFLOW_FILE = {
  STEPS: "__step_registrations.mjs",
  FLOW: "flow.mjs",
  ENTRY: "entry.mjs",
} as const;

export type WorkflowQueueTrigger = ReturnType<typeof getWorkflowQueueTrigger>;

class WorkflowRouteBuilder extends BaseBuilder {
  manifest: WorkflowManifest | undefined;

  readonly web: string;

  constructor(web: string) {
    const out = join(web, WORKFLOW_BUNDLE_DIRECTORY);
    super({
      buildTarget: "vercel-build-output-api",
      dirs: [WORKFLOWS_DIRECTORY],
      workingDir: web,
      stepsBundlePath: join(out, WORKFLOW_FILE.STEPS),
      workflowsBundlePath: join(out, WORKFLOW_FILE.FLOW),
      webhookBundlePath: join(out, "webhook.mjs"),
      discoverWorkflowsInNodeModules: false,
      sourcemap: false,
    });
    this.web = web;
  }

  async build(): Promise<void> {
    const out = join(this.web, WORKFLOW_BUNDLE_DIRECTORY);

    const { manifest } = await this.createCombinedBundle({
      inputFiles: await this.getInputFiles(),
      stepsOutfile: join(out, WORKFLOW_FILE.STEPS),
      flowOutfile: join(out, WORKFLOW_FILE.FLOW),
      bundleFinalOutput: false,
      format: "esm",
    });

    this.manifest = manifest;
  }
}

function compiledIds(manifest: WorkflowManifest): readonly string[] {
  return Object.values(manifest.workflows ?? {}).flatMap((byName) =>
    Object.values(byName).map((workflow) => workflow.workflowId),
  );
}

function entrySource(web: string): string {
  const workflows = join(web, WORKFLOWS_DIRECTORY);
  const route = join(web, WORKFLOW_BUNDLE_DIRECTORY, WORKFLOW_FILE.FLOW);

  return [
    `import ${JSON.stringify(join(workflows, "web-workflow-steps.ts"))};`,
    `import { POST } from ${JSON.stringify(route)};`,
    "export default { fetch: POST };",
    "",
  ].join("\n");
}

export async function workflowFunction(
  web: string,
): Promise<{ readonly entry: string; readonly trigger: WorkflowQueueTrigger }> {
  const out = join(web, WORKFLOW_BUNDLE_DIRECTORY);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });

  const builder = new WorkflowRouteBuilder(web);
  await builder.build();

  const compiled = [...compiledIds(builder.manifest ?? {})].sort();
  const named = [...Object.values(WORKFLOW_ID)].sort();

  if (JSON.stringify(compiled) !== JSON.stringify(named)) {
    throw new Error(
      `the workflows compiled (${compiled.join(", ")}) are not those workflow-ids.ts names (${named.join(", ")})`,
    );
  }

  const entry = join(out, WORKFLOW_FILE.ENTRY);
  await writeFile(entry, entrySource(web));

  return { entry, trigger: getWorkflowQueueTrigger() };
}
