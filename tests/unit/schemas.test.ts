import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { z } from "zod";
import {
  updateDocumentCategorySchema,
  updateLifecycleStageSchema,
  updateProjectCategorySchema,
  updateProjectTemplateSchema,
} from "@/server/modules/admin/admin.schema";
import { updateDepartmentSchema } from "@/server/modules/departments/department.service";
import { stakeholderSchema, updateStakeholderSchema } from "@/server/modules/projects/project.schema";
import { REGISTERS } from "@/server/modules/registers/register.definitions";
import { updateRoleSchema } from "@/server/modules/roles/role.schema";

/**
 * Regression guard for the Zod 4 upgrade: an update schema must only return the
 * fields the request sent. A default leaking in would overwrite stored values.
 */
const updates: Record<string, z.ZodType> = {
  updateLifecycleStageSchema,
  updateDocumentCategorySchema,
  updateProjectCategorySchema,
  updateProjectTemplateSchema,
  updateDepartmentSchema,
  updateRoleSchema,
  updateStakeholderSchema,
  ...Object.fromEntries(Object.entries(REGISTERS).map(([k, d]) => [`register:${k}`, d.updateSchema as z.ZodType])),
};

describe("update schemas", () => {
  for (const [name, schema] of Object.entries(updates)) {
    test(`${name} adds no fields to an empty body`, () => {
      const r = schema.safeParse({});
      assert.ok(r.success, `${name} rejected {}: ${JSON.stringify(r.error?.issues)}`);
      assert.deepEqual(Object.keys(r.data as object), []);
    });
  }

  test("a stakeholder update keeps influence and interest untouched", () => {
    assert.deepEqual(updateStakeholderSchema.parse({ name: "Dewi" }), { name: "Dewi" });
    // ...while the create schema still fills them in.
    const created = stakeholderSchema.parse({ name: "Dewi" });
    assert.equal(created.influence, 3);
    assert.equal(created.interest, 3);
  });

  test("validation still applies to the fields that are sent", () => {
    assert.equal(updateStakeholderSchema.safeParse({ influence: 9 }).success, false);
  });
});
