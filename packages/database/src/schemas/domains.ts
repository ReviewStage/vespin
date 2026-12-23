import { pgSchema } from "drizzle-orm/pg-core";

export const iam = pgSchema("iam");

export const work = pgSchema("work");

export const agents = pgSchema("agents");

export const comms = pgSchema("comms");

export const runtime = pgSchema("runtime");

export const media = pgSchema("media");

export const integrations = pgSchema("integrations");

export const ops = pgSchema("ops");
