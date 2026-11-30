// wasm-modules.d.ts -- a WebAssembly module a route imports, as its function's bundle inlines it (`function-bundles.ts`) and the local server answers it (`scripts/local-server.ts`): its bytes.

declare module "*.wasm" {
  const bytes: Uint8Array;
  export default bytes;
}
