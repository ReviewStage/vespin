import { Effect } from "effect";
import { createContext, useCallback, useContext, useSyncExternalStore } from "react";
import {
  listenQuery,
  type MutationAnswer,
  type OperationReplica,
  type QueryState,
  queryKey,
  queryState,
  type ReplicaMutation,
  type ReplicaQuery,
  sendMutation,
  type TransportFailure,
} from "./operations.js";

export const OperationReplicaContext = createContext<
  OperationReplica<TransportFailure> | undefined
>(undefined);

function useOperationReplica(): OperationReplica<TransportFailure> {
  const replica = useContext(OperationReplicaContext);

  if (replica === undefined) throw new Error("No OperationReplicaContext stands above this hook.");

  return replica;
}

export function useQuery<Input, Output, Row extends object, Change>(
  query: ReplicaQuery<Input, Output, Row, Change>,
  input: Input,
): QueryState<Row> {
  const replica = useOperationReplica();
  const key = queryKey(query, input);

  const listen = useCallback(
    (heard: () => void) => listenQuery(replica, query, key, heard),
    [replica, query, key],
  );

  const read = () => queryState(replica, query, key);

  return useSyncExternalStore(listen, read, read);
}

export function useMutation<Input, Output, Row extends object, Change>(
  mutation: ReplicaMutation<Input, Output, Row, Change>,
): (input: Input) => Promise<MutationAnswer<Output, TransportFailure>> {
  const replica = useOperationReplica();

  return useCallback(
    (input: Input) => Effect.runPromise(sendMutation(replica, mutation, input)),
    [replica, mutation],
  );
}
