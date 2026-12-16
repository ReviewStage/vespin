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
