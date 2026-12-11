export const APP_FLAVOR_NAME = {
  RELEASE: "release",
  PREVIEW: "preview",
};

const PREVIEW_ACCOUNT_ORIGIN_PATTERN =
  /^https:\/\/vespin-git-[a-z0-9-]+-stage-review\.vercel\.app$/;

const HOST_STATE_FOLDER_VARIABLE = "APP_HOST_STATE_FOLDER";
const HOST_LOG_FOLDER_VARIABLE = "APP_HOST_LOG_FOLDER";
const HOST_SENTRY_ENVIRONMENT_VARIABLE = "APP_HOST_SENTRY_ENVIRONMENT";
const SMOLVM_GUEST_ROLLOUT_PORT_VARIABLE = "SMOLVM_GUEST_ROLLOUT_HOST_PORT";
const PREVIEW_SMOLVM_GUEST_ROLLOUT_PORT = "10091";

const RELEASE_FLAVOR = Object.freeze({
  flavor: APP_FLAVOR_NAME.RELEASE,
  appId: "dev.vespin.app",
  appName: "Vespin",
  artifactName: "Vespin",
  updates: true,
  claimsLinks: true,
  host: Object.freeze({
    label: "dev.vespin.host",
    smolvmLabel: "dev.vespin.host.smolvm",
    standaloneLabel: "dev.vespin.host.standalone",
    stateFolder: ".local/state/vespin-host",
    environment: Object.freeze({}),
  }),
});

const PREVIEW_FLAVOR = Object.freeze({
  flavor: APP_FLAVOR_NAME.PREVIEW,
  appId: "dev.vespin.preview",
  appName: "Vespin Preview",
  artifactName: "Vespin-Preview",
  updates: false,
  claimsLinks: false,
  host: Object.freeze({
    label: "dev.vespin.preview.host",
    smolvmLabel: "dev.vespin.preview.host.smolvm",
    standaloneLabel: "dev.vespin.preview.host.standalone",
    stateFolder: ".local/state/vespin-preview-host",
    environment: Object.freeze({
      [HOST_STATE_FOLDER_VARIABLE]: ".local/state/vespin-preview-host",
      [HOST_LOG_FOLDER_VARIABLE]: "Library/Logs/Vespin Preview Host",
      [HOST_SENTRY_ENVIRONMENT_VARIABLE]: APP_FLAVOR_NAME.PREVIEW,
      [SMOLVM_GUEST_ROLLOUT_PORT_VARIABLE]: PREVIEW_SMOLVM_GUEST_ROLLOUT_PORT,
    }),
  }),
});

const FLAVORS = new Map([
  [APP_FLAVOR_NAME.RELEASE, RELEASE_FLAVOR],
  [APP_FLAVOR_NAME.PREVIEW, PREVIEW_FLAVOR],
]);

function setting(env, name) {
  return (env[name] ?? "").trim();
}

export function resolveAppFlavor(env) {
  const named = setting(env, "APP_BUILD_FLAVOR") || APP_FLAVOR_NAME.RELEASE;
  const accountOrigin = setting(env, "APP_FLAVOR_ACCOUNT_ORIGIN");
  const flavor = FLAVORS.get(named);

  if (flavor === undefined) {
    throw new Error(`APP_BUILD_FLAVOR "${named}" is not one of: ${[...FLAVORS.keys()].join(", ")}`);
  }

  if (flavor.flavor === APP_FLAVOR_NAME.RELEASE) {
    if (accountOrigin !== "") {
      throw new Error("APP_FLAVOR_ACCOUNT_ORIGIN is only for the preview flavor");
    }

    return flavor;
  }

  if (!PREVIEW_ACCOUNT_ORIGIN_PATTERN.test(accountOrigin)) {
    throw new Error(
      `The preview flavor needs APP_FLAVOR_ACCOUNT_ORIGIN set to a Preview's address matching ${PREVIEW_ACCOUNT_ORIGIN_PATTERN}, not "${accountOrigin}"`,
    );
  }

  return { ...flavor, accountOrigin };
}

export function appFlavorDefine(env) {
  const flavor = resolveAppFlavor(env);

  const baked = {
    flavor: flavor.flavor,
    appName: flavor.appName,
    updates: flavor.updates,
    claimsLinks: flavor.claimsLinks,
    host: flavor.host,
  };

  if (flavor.accountOrigin !== undefined) baked.accountOrigin = flavor.accountOrigin;

  return { PACKAGED_APP_FLAVOR: JSON.stringify(baked) };
}
