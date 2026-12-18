import bcrypt from "bcryptjs";
import { z } from "zod";

// No "server-only" import: also used by the seed script.

const COST = 12;

export const hashPassword = (plain: string) => bcrypt.hash(plain, COST);

export const verifyPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

/**
 * A real bcrypt hash (computed once per process) to compare against when the
 * user does not exist, so a failed login takes the same time either way and
 * does not reveal which accounts exist.
 */
let dummy: Promise<string> | undefined;
export const dummyHash = () => (dummy ??= hashPassword(`unused-${Math.random()}`));

export const passwordPolicy = z
  .string()
  .min(10, "At least 10 characters")
  .max(128, "At most 128 characters")
  .regex(/[a-z]/, "Must contain a lowercase letter")
  .regex(/[A-Z]/, "Must contain an uppercase letter")
  .regex(/[0-9]/, "Must contain a digit");
