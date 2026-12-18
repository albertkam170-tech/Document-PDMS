import "server-only";
import { notFound } from "@/server/http/errors";
import { REGISTERS } from "./register.definitions";
import { registerEngine, type RegisterEngine } from "./register.engine";

const engines = new Map<string, RegisterEngine>(Object.values(REGISTERS).map((def) => [def.slug, registerEngine(def)]));

/** Engine for a URL slug such as "risks"; 404 for anything that is not a register. */
export function registerFor(slug: string): RegisterEngine {
  const e = engines.get(slug);
  if (!e) throw notFound("Resource");
  return e;
}

export const REGISTER_SLUGS = [...engines.keys()];
