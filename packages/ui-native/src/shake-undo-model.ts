export const SHAKE_UNDO_ACTION = {
  RESOLVE: "Resolve",
  ACKNOWLEDGE: "Got it",
  DELETE_SECTION: "Delete Section",
  CLOSE_PULL_REQUEST: "Close Pull Request",
  RESTORE_VERSION: "Restore Version",
} as const;

export type ShakeUndoAction = (typeof SHAKE_UNDO_ACTION)[keyof typeof SHAKE_UNDO_ACTION];

export interface ShakeUndoBridge {
  readonly register: (id: string, actionName: ShakeUndoAction) => void;
  readonly withdraw: (id: string) => void;
  readonly clear: () => void;
}

export interface ShakeUndoRegistry {
  readonly register: (actionName: ShakeUndoAction, undo: () => void) => () => void;
  readonly perform: (id: string) => boolean;
  readonly clear: () => void;
  readonly size: () => number;
}

const MAX_UNDO_ENTRIES = 20;

export function createShakeUndoRegistry(bridge?: ShakeUndoBridge): ShakeUndoRegistry {
  let serial = 0;
  const handlers = new Map<string, () => void>();
  const order: string[] = [];

  const drop = (id: string): void => {
    const at = order.indexOf(id);

    if (at !== -1) order.splice(at, 1);
    handlers.delete(id);
  };

  return {
    register: (actionName, undo) => {
      serial += 1;
      const id = String(serial);
      handlers.set(id, undo);
      order.push(id);

      while (order.length > MAX_UNDO_ENTRIES) {
        const oldest = order.shift();

        if (oldest !== undefined) {
          handlers.delete(oldest);
          bridge?.withdraw(oldest);
        }
      }

      bridge?.register(id, actionName);

      return () => {
        if (!handlers.has(id)) return;
        drop(id);
        bridge?.withdraw(id);
      };
    },
    perform: (id) => {
      const undo = handlers.get(id);

      if (undo === undefined) return false;
      drop(id);
      undo();

      return true;
    },
    clear: () => {
      handlers.clear();
      order.length = 0;
      bridge?.clear();
    },
    size: () => handlers.size,
  };
}
