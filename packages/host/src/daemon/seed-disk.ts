import { SANDBOX_SEED } from "@repo/features/sandbox-request-wire";

const QCOW2 = {
  MAGIC: 0x514649fb,
  VERSION: 3,
  CLUSTER_BITS: 16,
  REFCOUNT_ORDER: 4,
  HEADER_LENGTH: 104,
  ENTRY_BYTES: 8,
  REFCOUNT_BYTES: 2,
} as const;

const CLUSTER_BYTES = 2 ** QCOW2.CLUSTER_BITS;

const L2_SPAN = (CLUSTER_BYTES / QCOW2.ENTRY_BYTES) * CLUSTER_BYTES;

const CLUSTER_AT = {
  HEADER: 0,
  REFCOUNT_TABLE: 1,
  REFCOUNT_BLOCK: 2,
  L1_TABLE: 3,
} as const;

const CLUSTERS = Object.keys(CLUSTER_AT).length;

const HEADER_AT = {
  MAGIC: 0,
  VERSION: 4,
  CLUSTER_BITS: 20,
  SIZE: 24,
  L1_SIZE: 36,
  L1_TABLE_OFFSET: 40,
  REFCOUNT_TABLE_OFFSET: 48,
  REFCOUNT_TABLE_CLUSTERS: 56,
  REFCOUNT_ORDER: 96,
  HEADER_LENGTH: 100,
} as const;

const GIB = 2 ** 30;

export const SEED_DISK = {
  VIRTUAL_BYTES: 64 * GIB,
  EMPTY_BASE: SANDBOX_SEED.EMPTY_BASE,
} as const;

const offsetOf = (cluster: number) => BigInt(cluster * CLUSTER_BYTES);

export function blankQcow2(virtualBytes: number): Uint8Array {
  const l1Entries = Math.ceil(virtualBytes / L2_SPAN);

  if (l1Entries * QCOW2.ENTRY_BYTES > CLUSTER_BYTES) {
    throw new RangeError(
      `a blank seed disk of ${virtualBytes} bytes needs more than one L1 cluster`,
    );
  }

  const image = new Uint8Array(CLUSTERS * CLUSTER_BYTES);
  const view = new DataView(image.buffer);
  view.setUint32(HEADER_AT.MAGIC, QCOW2.MAGIC);
  view.setUint32(HEADER_AT.VERSION, QCOW2.VERSION);
  view.setUint32(HEADER_AT.CLUSTER_BITS, QCOW2.CLUSTER_BITS);
  view.setBigUint64(HEADER_AT.SIZE, BigInt(virtualBytes));
  view.setUint32(HEADER_AT.L1_SIZE, l1Entries);
  view.setBigUint64(HEADER_AT.L1_TABLE_OFFSET, offsetOf(CLUSTER_AT.L1_TABLE));
  view.setBigUint64(HEADER_AT.REFCOUNT_TABLE_OFFSET, offsetOf(CLUSTER_AT.REFCOUNT_TABLE));
  view.setUint32(HEADER_AT.REFCOUNT_TABLE_CLUSTERS, 1);
  view.setUint32(HEADER_AT.REFCOUNT_ORDER, QCOW2.REFCOUNT_ORDER);
  view.setUint32(HEADER_AT.HEADER_LENGTH, QCOW2.HEADER_LENGTH);
  view.setBigUint64(CLUSTER_AT.REFCOUNT_TABLE * CLUSTER_BYTES, offsetOf(CLUSTER_AT.REFCOUNT_BLOCK));

  for (let cluster = 0; cluster < CLUSTERS; cluster += 1) {
    view.setUint16(CLUSTER_AT.REFCOUNT_BLOCK * CLUSTER_BYTES + cluster * QCOW2.REFCOUNT_BYTES, 1);
  }

  return image;
}
