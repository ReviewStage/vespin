export interface AddressMemory<Value> {
  readonly read: (address: string) => Value | undefined;
  readonly keep: (address: string, value: Value) => void;
}

export function addressMemory<Value>(limit: number): AddressMemory<Value> {
  const kept = new Map<string, Value>();

  return {
    read: (address) => kept.get(address),
    keep: (address, value) => {
      kept.delete(address);
      kept.set(address, value);
      const oldest = kept.keys().next().value;

      if (kept.size > limit && oldest !== undefined) kept.delete(oldest);
    },
  };
}

export type AccountMemory<Value> = (account: string | undefined) => AddressMemory<Value>;

interface HeldMemory<Value> {
  readonly account: string | undefined;
  readonly memory: AddressMemory<Value>;
}

const forgets = new Set<() => void>();

export function forgetAccountMemories(): void {
  for (const forget of forgets) forget();
}

export function accountMemory<Value>(limit: number): AccountMemory<Value> {
  let held: HeldMemory<Value> = { account: undefined, memory: addressMemory(limit) };

  forgets.add(() => {
    held = { account: undefined, memory: addressMemory(limit) };
  });

  return (account) => {
    if (held.account !== account) held = { account, memory: addressMemory(limit) };

    return held.memory;
  };
}
