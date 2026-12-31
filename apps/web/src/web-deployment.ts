const PRODUCTION_DEPLOYMENT = "production";

declare const WEB_DEPLOYMENT: string | undefined;

export function webDeployment(): string {
  return typeof WEB_DEPLOYMENT === "undefined" ? "" : WEB_DEPLOYMENT;
}

export function onProduction(): boolean {
  return webDeployment() === PRODUCTION_DEPLOYMENT;
}
