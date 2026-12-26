export const CLOUD_CHECKOUT_PATH = "/workspace/repository";

const CLOUD_WORKSPACE_ROOTS = ["/workspace/", "/data/workspace/"] as const;

const OLD_CHECKOUT = "repository/";

function inCloudCheckout(path: string, repository: string | null): string | undefined {
  const root = CLOUD_WORKSPACE_ROOTS.find((each) => path.startsWith(each));

  if (root === undefined) return undefined;
  const within = path.slice(root.length);

  if (within.startsWith(OLD_CHECKOUT)) return within.slice(OLD_CHECKOUT.length);

  if (repository === null) return undefined;
  const own = `${repository}/`;

  return within.toLowerCase().startsWith(own.toLowerCase()) ? within.slice(own.length) : undefined;
}

export const DEVICE_AGENT_FOLDER = {
  ROOT: ".vespin/agents",
  REPOSITORY: "repository",
} as const;

function inMacCheckout(path: string): string | undefined {
  const root = `/${DEVICE_AGENT_FOLDER.ROOT}/`;
  const at = path.indexOf(root);

  if (at < 0) return undefined;
  const agent = path.slice(at + root.length);
  const slash = agent.indexOf("/");
  const checkout = `${DEVICE_AGENT_FOLDER.REPOSITORY}/`;

  if (slash <= 0 || !agent.startsWith(checkout, slash + 1)) return undefined;

  return agent.slice(slash + 1 + checkout.length);
}

function isNoStep(step: string): boolean {
  return step === "" || step === "." || step === "..";
}

export function checkoutRelativePath(
  written: string,
  repository: string | null,
): string | undefined {
  const dotted = written.startsWith("./");
  const plain = dotted ? written.slice(2) : written;
  const absolute = !dotted && plain.startsWith("/");
  const steps = plain.split("/");

  if ((absolute ? steps.slice(1) : steps).some(isNoStep)) return undefined;

  if (!absolute) return plain;

  return inCloudCheckout(plain, repository) ?? inMacCheckout(plain);
}
