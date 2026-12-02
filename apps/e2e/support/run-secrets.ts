import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

const RUN_SECRETS_VARIABLE = "APP_E2E_RUN_SECRETS";

export const DATABASE_URL_FILE = ".build/database-url";

export const DATABASE_URL_PATH = fileURLToPath(new URL(`../${DATABASE_URL_FILE}`, import.meta.url));

export interface RunSecrets {
  readonly BETTER_AUTH_SECRET: string;
  readonly CRON_SECRET: string;
  readonly PROVIDER_KEY_ENCRYPTION_KEYS: string;
}

function secret(): string {
  return randomBytes(32).toString("base64");
}

function runSecrets(): RunSecrets {
  const standing = process.env[RUN_SECRETS_VARIABLE];

  if (standing !== undefined) {
    // SAFETY: only this function writes the variable, as the JSON of a `RunSecrets`, and a worker inherits it from the runner unchanged.
    return JSON.parse(standing) as RunSecrets;
  }

  const made: RunSecrets = {
    BETTER_AUTH_SECRET: secret(),
    CRON_SECRET: secret(),
    PROVIDER_KEY_ENCRYPTION_KEYS: `1:${secret()}`,
  };

  process.env[RUN_SECRETS_VARIABLE] = JSON.stringify(made);

  return made;
}

export const RUN_SECRETS = runSecrets();
