import type {
  NetInfoCellularGeneration,
  NetInfoState,
  NetInfoStateType,
} from "@react-native-community/netinfo";

export type NetworkContext = {
  readonly network_type: `${NetInfoStateType}` | null;
  readonly cellular_generation: `${NetInfoCellularGeneration}` | null;
  readonly internet_reachable: boolean | null;
  readonly connection_expensive: boolean | null;
};

export const NO_NETWORK_CONTEXT: NetworkContext = {
  network_type: null,
  cellular_generation: null,
  internet_reachable: null,
  connection_expensive: null,
};

export function networkContext(state: NetInfoState): NetworkContext {
  return {
    network_type: state.type,
    cellular_generation: state.type === "cellular" ? state.details.cellularGeneration : null,
    internet_reachable: state.isInternetReachable ?? null,
    connection_expensive: state.details?.isConnectionExpensive ?? null,
  };
}

export function networkTags(context: NetworkContext) {
  return {
    network_type: context.network_type,
    cellular_generation: context.cellular_generation,
    internet_reachable: context.internet_reachable?.toString() ?? null,
    connection_expensive: context.connection_expensive?.toString() ?? null,
  };
}

export function onNetworkContextChanged(
  listen: (listener: (state: NetInfoState) => void) => () => void,
  changed: (context: NetworkContext) => void,
): () => void {
  let told: string | undefined;

  return listen((state) => {
    const context = networkContext(state);
    const key = JSON.stringify(context);

    if (key === told) return;
    told = key;
    changed(context);
  });
}
