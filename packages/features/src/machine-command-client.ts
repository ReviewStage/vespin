import type { HostedServiceTarget } from "./account-call.js";
import { machineCommandsContract } from "./contract/machine-commands.js";
import { askLiveRead, type HostedPoll, hostedCall } from "./hosted-call.js";
import { failureSetOf } from "./hosted-failure.js";
import { type HostedClient, hostedClient } from "./hosted-link.js";
import type { AnyLiveRead, LiveReadAsked } from "./live-read.js";
import type { MachineAskAnswerRequest, MachineAskRequest } from "./machine-ask-wire.js";
import {
  type AllowedAppLook,
  type MachineCommandKind,
  type MachineCommandResult,
  type MachineDeviceJoinRequest,
  type MachineDeviceSettings,
  type MachineUsage,
  machineCommandKindsQuery,
} from "./machine-command-wire.js";

export const MACHINE_COMMAND_CALL_FAILURE = failureSetOf(machineCommandsContract);

export type MachineCommandCallFailure =
  (typeof MACHINE_COMMAND_CALL_FAILURE)[keyof typeof MACHINE_COMMAND_CALL_FAILURE];

export const MACHINE_COMMAND_NOT_CLAIMED = {
  failure: MACHINE_COMMAND_CALL_FAILURE.NOT_FOUND,
} as const;

export class HostedMachineCommandClient {
  readonly #hosted: HostedClient;

  constructor(options: HostedServiceTarget) {
    this.#hosted = hostedClient({
      baseUrl: options.serviceBaseUrl,
      credential: options.credential,
    });
  }

  settle(id: string, result: MachineCommandResult) {
    return hostedCall(this.#hosted.machineCommands.settle, { id, result });
  }

  postRecording(id: string, mp4: string) {
    return hostedCall(this.#hosted.machineCommands.recording, { id, mp4 });
  }

  liveRead<Read extends AnyLiveRead>(read: Read, params: LiveReadAsked<Read>, poll?: HostedPoll) {
    return askLiveRead(this.#hosted.live, read, params, poll);
  }

  claim(id: string, deviceId?: string) {
    return hostedCall(
      this.#hosted.machineCommands.claim,
      deviceId === undefined ? { id } : { id, deviceId },
    );
  }

  listening(kinds: readonly MachineCommandKind[], deviceId?: string, usage?: MachineUsage) {
    const query = machineCommandKindsQuery(kinds);

    return hostedCall(this.#hosted.machineCommands.listening, {
      kinds: query,
      ...(deviceId === undefined ? undefined : { deviceId }),
      ...(usage === undefined ? undefined : { usage }),
    });
  }

  join(request: MachineDeviceJoinRequest) {
    return hostedCall(this.#hosted.machineCommands.join, request);
  }

  saveDeviceSettings(deviceId: string, settings: MachineDeviceSettings) {
    return hostedCall(this.#hosted.machineCommands.saveDeviceSettings, { deviceId, settings });
  }

  saveDeviceAppLooks(deviceId: string, looks: readonly AllowedAppLook[]) {
    return hostedCall(this.#hosted.machineCommands.saveDeviceAppLooks, { deviceId, looks });
  }

  postAsk(request: MachineAskRequest) {
    return hostedCall(this.#hosted.machineCommands.ask, request);
  }

  closeAsk(id: string) {
    return hostedCall(this.#hosted.machineCommands.closeAsk, { id });
  }

  lapseAsk(id: string) {
    return hostedCall(this.#hosted.machineCommands.lapseAsk, { id });
  }

  answerAsk(answer: MachineAskAnswerRequest) {
    return hostedCall(this.#hosted.hosts.answerMachineAsk, answer);
  }
}
