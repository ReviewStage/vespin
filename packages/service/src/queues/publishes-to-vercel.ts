import { Config, ConfigProvider, Effect, Option } from "effect";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";

export const publishesToVercel = Config.option(
  Config.String(AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT),
).pipe(
  Effect.map(
    Option.exists(
      (named) =>
        named === DEPLOYMENT_ENVIRONMENT.PRODUCTION || named === DEPLOYMENT_ENVIRONMENT.PREVIEW,
    ),
  ),
  Effect.provideServiceEffect(
    ConfigProvider.ConfigProvider,
    Effect.sync(() => ConfigProvider.fromEnv()),
  ),
);
