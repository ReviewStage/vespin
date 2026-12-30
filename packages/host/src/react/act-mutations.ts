import { mutationOptions, useMutation } from "@tanstack/react-query";
import type {
  ActPortClient,
  PortActKind,
  PortActPayload,
  PortActResult,
} from "../contract/index.js";
import { useHostActs } from "./host-data.js";

export type ActVariables<Kind extends PortActKind> =
  PortActPayload<Kind> extends undefined ? void : PortActPayload<Kind>;

export function actMutation<Kind extends PortActKind>(acts: ActPortClient, kind: Kind) {
  return mutationOptions<PortActResult<Kind>, Error, ActVariables<Kind>>({
    mutationKey: [kind],
    mutationFn: (variables) => {
      // SAFETY: the contract keys each procedure by its kind, and `ActVariables` is that kind's payload.
      const send = acts[kind] as (payload: ActVariables<Kind>) => Promise<PortActResult<Kind>>;

      return send(variables);
    },
  });
}

export function useActMutation<Kind extends PortActKind>(kind: Kind) {
  return useMutation(actMutation(useHostActs(), kind));
}
