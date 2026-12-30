import { expect, it } from "vitest";
import { connectedModels } from "./model-connect.js";
import { type CatalogModel, MODEL_PROVIDER } from "./models-wire.js";

const CONNECTED: CatalogModel = {
  id: "anthropic/claude-opus-5.6",
  name: "Claude Opus 5.6",
  provider: MODEL_PROVIDER.ANTHROPIC,
  efforts: [],
};

const UNCONNECTED: CatalogModel = {
  id: "cursor/composer-2.5",
  name: "Composer 2.5",
  provider: MODEL_PROVIDER.CURSOR,
  efforts: [],
  credentialMissing: true,
};

it("leaves out models nothing can pay for, save the one chosen", () => {
  const models = [CONNECTED, UNCONNECTED];

  expect(connectedModels(models, CONNECTED.id)).toEqual([CONNECTED]);
  expect(connectedModels(models, undefined)).toEqual([CONNECTED]);
  expect(connectedModels(models, UNCONNECTED.id)).toEqual(models);
});
