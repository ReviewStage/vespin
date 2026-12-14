import type { DatabaseServices } from "@repo/database/core/query";
import type { AgentMachineKind } from "@repo/features/agent-wire";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import type { SandboxRegistry } from "@repo/sandbox";
import { Effect, Layer } from "effect";
import type { HttpClient } from "effect/http";
import { AgentMachine, type AgentMachineService, type MachineLifecycle } from "./agent-machine.js";
import { type DeviceMachineService, deviceMachine } from "./device-machine.js";
import { runsInSandbox, type SandboxedAgent } from "./in-sandbox.js";
import { type SandboxMachineOptions, sandboxLifecycle, sandboxMachine } from "./sandbox-machine.js";

function routedLifecycle(cloud: MachineLifecycle, mac: DeviceMachineService): MachineLifecycle {
  const of = (machine: AgentMachineKind): MachineLifecycle =>
    machine === AGENT_MACHINE.DEVICE ? mac : cloud;

  const bySession = <A, E, R>(
    session: string,
    call: (machine: MachineLifecycle) => Effect.Effect<A, E, R>,
  ) => Effect.flatMap(mac.owns(session), (owned) => call(owned ? mac : cloud));

  return {
    findPlace: (userId, session) =>
      bySession(session, (machine) => machine.findPlace(userId, session)),
    recordRunner: (place, record) => of(place.machine).recordRunner(place, record),
    writeGitHubCredential: (place, credential, homeFiles) =>
      of(place.machine).writeGitHubCredential(place, credential, homeFiles),
    stop: (place) => of(place.machine).stop(place),
    discard: (found) => of(found.machine).discard(found),
    writeFiles: (place, files) => of(place.machine).writeFiles(place, files),
    writeHomeFiles: (place, files) => of(place.machine).writeHomeFiles(place, files),
    fetchFiles: (place, files) => of(place.machine).fetchFiles(place, files),
    writeLine: (handle, text) => of(handle.machine).writeLine(handle, text),
    wrote: (handle, text) => of(handle.machine).wrote(handle, text),
    runnerExit: (handle, within) => of(handle.machine).runnerExit(handle, within),
    kill: (handle) => of(handle.machine).kill(handle),
    readFile: (session, path, bound) =>
      bySession(session, (machine) => machine.readFile(session, path, bound)),
    checkoutPath: (session) => bySession(session, (machine) => machine.checkoutPath(session)),
    writeFile: (session, file) => bySession(session, (machine) => machine.writeFile(session, file)),
    restoreCheckout: (session, snapshot) =>
      bySession(session, (machine) => machine.restoreCheckout(session, snapshot)),
    diffCheckout: (session, range) =>
      bySession(session, (machine) => machine.diffCheckout(session, range)),
    phoneVideo: (session, path) =>
      bySession(session, (machine) => machine.phoneVideo(session, path)),
    phoneAudio: (session, path) =>
      bySession(session, (machine) => machine.phoneAudio(session, path)),
    burnedVideo: (session, path, marks) =>
      bySession(session, (machine) => machine.burnedVideo(session, path, marks)),
    renderRecordingGif: (session, options) =>
      bySession(session, (machine) => machine.renderRecordingGif(session, options)),
    burnedComparisonVideo: (session, options) =>
      bySession(session, (machine) => machine.burnedComparisonVideo(session, options)),
    renderComparisonGif: (session, options) =>
      bySession(session, (machine) => machine.renderComparisonGif(session, options)),
    selfUpload: (session) => bySession(session, (machine) => machine.selfUpload(session)),
  };
}

function routedMachine(cloud: AgentMachineService, mac: DeviceMachineService): AgentMachineService {
  const of = (machine: AgentMachineKind | undefined): AgentMachineService =>
    machine === AGENT_MACHINE.DEVICE ? mac : cloud;

  const ofAgent = (agent: SandboxedAgent): AgentMachineService =>
    runsInSandbox(agent) ? cloud : mac;

  return {
    ...routedLifecycle(cloud, mac),
    layout: (agent) => ofAgent(agent).layout(agent),
    open: (ask, use) => ofAgent(ask.agent).open(ask, use),
    resume: (found, agent) => of(found.machine).resume(found, agent),
    checkOutMissing: (place, target, agent, setup, setUpDue) =>
      of(place.machine).checkOutMissing(place, target, agent, setup, setUpDue),
    launchRunner: (place, launch) => of(place.machine).launchRunner(place, launch),
  };
}

export const deploymentLifecycle: Effect.Effect<
  MachineLifecycle,
  never,
  HttpClient.HttpClient | DatabaseServices | SandboxRegistry
> = Effect.gen(function* () {
  return routedLifecycle(
    sandboxLifecycle(yield* Effect.context<DatabaseServices | SandboxRegistry>()),
    yield* deviceMachine,
  );
});

export function agentMachinesLayer(
  options: SandboxMachineOptions,
): Layer.Layer<AgentMachine, never, HttpClient.HttpClient | DatabaseServices | SandboxRegistry> {
  return Layer.effect(
    AgentMachine,
    Effect.gen(function* () {
      return routedMachine(
        sandboxMachine(options.run, yield* Effect.context<DatabaseServices | SandboxRegistry>()),
        yield* deviceMachine,
      );
    }),
  );
}
