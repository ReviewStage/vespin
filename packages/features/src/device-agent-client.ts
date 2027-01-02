import type { AnyProcedureContract } from "@orpc/contract";
import { Effect, Schema } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import type { HostedServiceTarget } from "./account-call.js";
import { operationsContract } from "./contract/operations.js";
import type {
  DeviceAgentAnswer,
  DeviceAgentLaunchSecrets,
  DeviceAgentLine,
  DeviceAgentRelease,
  DeviceAgentRequest,
  DeviceArch,
  DeviceCapability,
  DeviceLaunchStep,
  DeviceLaunchUnstarted,
  DeviceMachine,
  DevicePlatform,
  DeviceSetup,
  DeviceVmsUnavailable,
  HostUpdate,
} from "./device-agent-wire.js";
import { DEVICE_AGENT_REQUEST_KIND } from "./device-agent-wire.js";
import type {
  HostEnrollAnswer,
  HostPairingPollAnswer,
  HostPairingStartAnswer,
  HostPairingStartRequest,
  OwnDeviceEnrollRequest,
} from "./host-wire.js";
import { hostedCall } from "./hosted-call.js";
import { failureSetOf, type HostedFailed } from "./hosted-failure.js";
import { HOSTED_DEADLINE, type HostedClient, hostedClient } from "./hosted-link.js";
import type {
  ClaimedSandboxRequest,
  HeldVm,
  SandboxOutcome,
  WaitingSandboxRequest,
  WantedVm,
} from "./sandbox-request-wire.js";
import { HOSTED_API_ERROR, type HostedApiError } from "./service-wire.js";

const encodeBytes = Schema.encodeSync(Schema.Uint8ArrayFromBase64);

function wireAnswer(answer: DeviceAgentAnswer) {
  if (answer.kind === DEVICE_AGENT_REQUEST_KIND.READ_FILE) {
    return { ...answer, bytes: answer.bytes === null ? null : encodeBytes(answer.bytes) };
  }

  if (answer.kind === DEVICE_AGENT_REQUEST_KIND.PROBE_FILE) {
    return { ...answer, head: encodeBytes(answer.head) };
  }

  return answer;
}

export const DEVICE_AGENT_NOT_CLAIMED = { claimed: false } as const;

export interface DeviceAgentClaimedLine {
  readonly line: DeviceAgentLine;
  readonly secrets?: DeviceAgentLaunchSecrets | undefined;
  readonly secretsGone?: true | undefined;
}

export interface DeviceAgentBeat {
  readonly openLaunches: readonly string[];
  readonly release?: DeviceAgentRelease | undefined;
  readonly image?: string | undefined;
}

export interface DeviceAgentUpdate {
  readonly update: HostUpdate;
  readonly updateFailure?: string | undefined;
}

export interface DeviceAgentDevice extends DeviceMachine {
  readonly name: string;
  readonly platform: DevicePlatform;
  readonly arch: DeviceArch;
  readonly home: string;
  readonly agentsFolder: string;
  readonly tempFolder: string;
  readonly attachmentsFolder: string;
  readonly claudeExecutable: string;
  readonly codexExecutable?: string | undefined;
  readonly cursorSdk?: string | undefined;
  readonly agyExecutable?: string | undefined;
  readonly capabilities: readonly DeviceCapability[];
  readonly setup?: DeviceSetup | undefined;
  readonly setupFailure?: string | undefined;
  readonly vmsUnavailable?: DeviceVmsUnavailable | undefined;
}

type DeclaredBy<Procedure extends AnyProcedureContract> = keyof Procedure["~orpc"]["errorMap"] &
  HostedApiError;

const { startPairing, pollPairing, enrollOwn, ...deviceCalls } = operationsContract.deviceAgents;

const HOST_JOIN_RENAMES = {
  [HOSTED_API_ERROR.HOST_UPGRADE_NEEDED]: "upgrade-needed",
  [HOSTED_API_ERROR.QUOTA_EXHAUSTED]: "braked",
  [HOSTED_API_ERROR.INVALID_TOKEN]: "refused",
  [HOSTED_API_ERROR.INVALID_REQUEST]: "refused",
  [HOSTED_API_ERROR.UNAVAILABLE]: "refused",
  [HOSTED_API_ERROR.REQUEST_TOO_LARGE]: "refused",
  [HOSTED_API_ERROR.METHOD_NOT_ALLOWED]: "refused",
} as const;

const HOST_PAIRING_RENAMES = {
  ...HOST_JOIN_RENAMES,
  [HOSTED_API_ERROR.NOT_FOUND]: "refused",
} as const;

const DEVICE_AGENT_RENAMES = {
  [HOSTED_API_ERROR.INVALID_TOKEN]: HOSTED_API_ERROR.INVALID_TOKEN,
  [HOSTED_API_ERROR.INVALID_REQUEST]: HOSTED_API_ERROR.INVALID_REQUEST,
  [HOSTED_API_ERROR.UNAVAILABLE]: HOSTED_API_ERROR.UNAVAILABLE,
  [HOSTED_API_ERROR.REQUEST_TOO_LARGE]: HOSTED_API_ERROR.REQUEST_TOO_LARGE,
} as const;

const DEVICE_AGENT_FAILURE = failureSetOf(deviceCalls, { as: DEVICE_AGENT_RENAMES });

export const HOST_PAIRING_FAILURE = failureSetOf(
  { startPairing, pollPairing },
  { as: HOST_PAIRING_RENAMES },
);

export type HostPairingFailed = HostedFailed<
  DeclaredBy<typeof startPairing> | DeclaredBy<typeof pollPairing>,
  typeof HOST_PAIRING_RENAMES
>;

export type HostPairingOutcome<Answer> = Answer | HostPairingFailed;

export function startHostPairing(
  serviceBaseUrl: string,
  request: HostPairingStartRequest,
): Effect.Effect<HostPairingOutcome<HostPairingStartAnswer>, never, HttpClient.HttpClient> {
  const hosted = hostedClient({ baseUrl: serviceBaseUrl, credential: {} });

  return hostedCall(hosted.deviceAgents.startPairing, request, { as: HOST_PAIRING_RENAMES });
}

export function pollHostPairing(
  serviceBaseUrl: string,
  pollSecret: string,
): Effect.Effect<HostPairingOutcome<HostPairingPollAnswer>, never, HttpClient.HttpClient> {
  const bearer = `Bearer ${pollSecret}`;

  const hosted = hostedClient({
    baseUrl: serviceBaseUrl,
    credential: { authorization: () => Effect.succeed(bearer) },
  });

  return hostedCall(hosted.deviceAgents.pollPairing, undefined, { as: HOST_PAIRING_RENAMES });
}

type OwnEnrollingMachine = Required<Pick<OwnDeviceEnrollRequest, "name" | "platform" | "arch">> &
  DeviceMachine;

export const OWN_ENROLL_FAILURE = failureSetOf({ enrollOwn }, { as: HOST_JOIN_RENAMES });

export type OwnEnrollOutcome =
  | HostEnrollAnswer
  | HostedFailed<DeclaredBy<typeof enrollOwn>, typeof HOST_JOIN_RENAMES>;

function refused<Answer extends object>(answer: Answer): boolean {
  return "failure" in answer && answer.failure !== DEVICE_AGENT_FAILURE.UNANSWERED;
}

export class HostedDeviceAgentClient {
  readonly #hosted: HostedClient;

  constructor(options: HostedServiceTarget) {
    this.#hosted = hostedClient({
      baseUrl: options.serviceBaseUrl,
      credential: options.credential,
    });
  }

  enrollOwn(
    deviceId: string,
    machine?: OwnEnrollingMachine,
  ): Effect.Effect<OwnEnrollOutcome, never, HttpClient.HttpClient> {
    return hostedCall(
      this.#hosted.deviceAgents.enrollOwn,
      { deviceId, ...machine },
      { as: HOST_JOIN_RENAMES },
    );
  }

  leave(deviceId: string): Effect.Effect<boolean, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.deviceAgents.leave, { deviceId }, { as: DEVICE_AGENT_RENAMES }),
      (answer) => !("failure" in answer) || answer.failure === DEVICE_AGENT_FAILURE.INVALID_TOKEN,
    );
  }

  register(
    deviceId: string,
    device: DeviceAgentDevice,
  ): Effect.Effect<boolean, never, HttpClient.HttpClient> {
    const {
      codexExecutable,
      cursorSdk,
      agyExecutable,
      capabilities,
      setup,
      setupFailure,
      vmsUnavailable,
      ...rest
    } = device;

    const input = {
      deviceId,
      ...rest,
      ...(codexExecutable === undefined ? undefined : { codexExecutable }),
      ...(cursorSdk === undefined ? undefined : { cursorSdk }),
      ...(agyExecutable === undefined ? undefined : { agyExecutable }),
      ...(capabilities.length === 0 ? undefined : { capabilities }),
      ...(setup === undefined ? undefined : { setup }),
      ...(setup === undefined || setupFailure === undefined ? undefined : { setupFailure }),
      ...(vmsUnavailable === undefined ? undefined : { vmsUnavailable }),
    };

    return Effect.map(
      hostedCall(this.#hosted.deviceAgents.register, input),
      (answer) => !("failure" in answer),
    );
  }

  beat(
    deviceId: string,
    updating?: DeviceAgentUpdate,
  ): Effect.Effect<DeviceAgentBeat | undefined, never, HttpClient.HttpClient> {
    const failure = updating?.updateFailure;

    const input = {
      deviceId,
      ...(updating === undefined ? undefined : { update: updating.update }),
      ...(updating === undefined || failure === undefined ? undefined : { updateFailure: failure }),
    };

    return Effect.map(
      hostedCall(this.#hosted.deviceAgents.beat, input),
      (answer): DeviceAgentBeat | undefined =>
        "failure" in answer
          ? undefined
          : { openLaunches: answer.openLaunches, release: answer.release, image: answer.image },
    );
  }

  lines(
    deviceId: string,
  ): Effect.Effect<readonly DeviceAgentLine[] | undefined, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.deviceAgents.lines, { deviceId }, { deadline: HOSTED_DEADLINE.HELD }),
      (answer) => ("failure" in answer ? undefined : answer.lines),
    );
  }

  claimLine(
    deviceId: string,
    id: string,
    claimToken?: string,
  ): Effect.Effect<
    DeviceAgentClaimedLine | typeof DEVICE_AGENT_NOT_CLAIMED | undefined,
    never,
    HttpClient.HttpClient
  > {
    const claimed = (named: string | undefined) =>
      hostedCall(
        this.#hosted.deviceAgents.claimLine,
        { deviceId, id, ...(named !== undefined && { claimToken: named }) },
        { as: DEVICE_AGENT_RENAMES },
      );

    return claimed(claimToken).pipe(
      Effect.flatMap((answer) =>
        claimToken !== undefined && refused(answer) ? claimed(undefined) : Effect.succeed(answer),
      ),
      Effect.map((answer): DeviceAgentClaimedLine | typeof DEVICE_AGENT_NOT_CLAIMED | undefined => {
        if (!("failure" in answer)) return answer;

        return refused(answer) ? DEVICE_AGENT_NOT_CLAIMED : undefined;
      }),
    );
  }

  lineStep(
    deviceId: string,
    id: string,
    step: DeviceLaunchStep,
  ): Effect.Effect<boolean, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.deviceAgents.lineStep, { deviceId, id, step }),
      (answer) => !("failure" in answer),
    );
  }

  settleLine(
    deviceId: string,
    id: string,
    exitCode?: number,
    unstarted?: DeviceLaunchUnstarted,
  ): Effect.Effect<boolean, never, HttpClient.HttpClient> {
    const input = {
      deviceId,
      id,
      ...(exitCode !== undefined && { exitCode }),
      ...(unstarted !== undefined && { unstarted }),
    };

    return Effect.map(
      hostedCall(this.#hosted.deviceAgents.settleLine, input),
      (answer) => !("failure" in answer),
    );
  }

  requests(
    deviceId: string,
  ): Effect.Effect<readonly DeviceAgentRequest[] | undefined, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(
        this.#hosted.deviceAgents.requests,
        { deviceId },
        { deadline: HOSTED_DEADLINE.HELD },
      ),
      (answer) => ("failure" in answer ? undefined : answer.requests),
    );
  }

  claimRequest(
    deviceId: string,
    id: string,
  ): Effect.Effect<
    DeviceAgentRequest | typeof DEVICE_AGENT_NOT_CLAIMED | undefined,
    never,
    HttpClient.HttpClient
  > {
    return Effect.map(
      hostedCall(
        this.#hosted.deviceAgents.claimRequest,
        { deviceId, id },
        { as: DEVICE_AGENT_RENAMES },
      ),
      (answer): DeviceAgentRequest | typeof DEVICE_AGENT_NOT_CLAIMED | undefined => {
        if (!("failure" in answer)) return answer.request ?? DEVICE_AGENT_NOT_CLAIMED;

        return refused(answer) ? DEVICE_AGENT_NOT_CLAIMED : undefined;
      },
    );
  }

  answerRequest(
    deviceId: string,
    id: string,
    answer: DeviceAgentAnswer,
  ): Effect.Effect<boolean, never, HttpClient.HttpClient> {
    const wire = wireAnswer(answer);

    return Effect.map(
      hostedCall(this.#hosted.deviceAgents.answerRequest, { deviceId, id, answer: wire }),
      (answered) => !("failure" in answered),
    );
  }

  sandboxRequests(
    deviceId: string,
  ): Effect.Effect<readonly WaitingSandboxRequest[] | undefined, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(
        this.#hosted.deviceAgents.sandboxRequests,
        { deviceId },
        { deadline: HOSTED_DEADLINE.HELD },
      ),
      (answer) => ("failure" in answer ? undefined : answer.requests),
    );
  }

  claimSandboxRequest(
    deviceId: string,
    id: string,
  ): Effect.Effect<
    ClaimedSandboxRequest | typeof DEVICE_AGENT_NOT_CLAIMED | undefined,
    never,
    HttpClient.HttpClient
  > {
    return Effect.map(
      hostedCall(
        this.#hosted.deviceAgents.claimSandboxRequest,
        { deviceId, id },
        { as: DEVICE_AGENT_RENAMES },
      ),
      (answer): ClaimedSandboxRequest | typeof DEVICE_AGENT_NOT_CLAIMED | undefined => {
        if (!("failure" in answer)) return answer.request;

        return refused(answer) ? DEVICE_AGENT_NOT_CLAIMED : undefined;
      },
    );
  }

  answerSandboxRequest(
    deviceId: string,
    id: string,
    outcome: SandboxOutcome,
  ): Effect.Effect<boolean, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.deviceAgents.answerSandboxRequest, { deviceId, id, outcome }),
      (answered) => !("failure" in answered),
    );
  }

  reportSandboxes(
    deviceId: string,
    vms: readonly HeldVm[],
  ): Effect.Effect<readonly WantedVm[] | undefined, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.deviceAgents.reportSandboxes, { deviceId, vms }),
      (answer) => ("failure" in answer ? undefined : answer.wanted),
    );
  }
}
