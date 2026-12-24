import { ROLLOUT, type Rollouts } from "@repo/features/rollouts";

export const RENDERER_CLIENT = {
  GLOBAL: "rendererClient",
  CHANNEL: "app:service-port",
  REQUEST: "app:service-port",
  DOCUMENT: "renderer-client.html",
} as const;

const ARGUMENT = "--renderer-client=";

export interface RendererClient {
  readonly serviceBaseUrl: string;
}

export function rendererClientAtLaunch(config: {
  readonly rollouts: Rollouts;
  readonly hostedServiceBaseUrl: string;
}): RendererClient | undefined {
  return config.rollouts[ROLLOUT.DESKTOP_RENDERER_CLIENT]
    ? { serviceBaseUrl: config.hostedServiceBaseUrl }
    : undefined;
}

export function rendererClientArguments(client: RendererClient | undefined): string[] {
  return client === undefined ? [] : [`${ARGUMENT}${client.serviceBaseUrl}`];
}

export function rendererClientNamed(argv: readonly string[]): RendererClient | undefined {
  const named = argv.find((argument) => argument.startsWith(ARGUMENT));

  return named === undefined ? undefined : { serviceBaseUrl: named.slice(ARGUMENT.length) };
}
