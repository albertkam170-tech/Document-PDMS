import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { hasPermission } from "@/server/rbac/authorize";
import { ALL_PERMISSIONS, DEFAULT_ROLES, expandPermissionPatterns, isPermissionCode } from "@/server/rbac/permissions";

const grant = (code: string, scope: Partial<{ departmentId: string; lifecycleStageId: string; documentCategoryId: string }> = {}) => ({
  code,
  departmentId: scope.departmentId ?? null,
  lifecycleStageId: scope.lifecycleStageId ?? null,
  documentCategoryId: scope.documentCategoryId ?? null,
});

describe("permission catalog", () => {
  test("patterns expand to concrete codes", () => {
    assert.deepEqual(expandPermissionPatterns(["audit:*"]), ["audit:view"]);
    assert.ok(expandPermissionPatterns(["*:view"]).every((c) => c.endsWith(":view") || c.endsWith(":view")));
    assert.equal(expandPermissionPatterns(["*"]).length, ALL_PERMISSIONS.length);
    assert.deepEqual(expandPermissionPatterns(["nope:*"]), []);
  });
  test("every default role grant names a real permission", () => {
    for (const r of DEFAULT_ROLES) for (const c of expandPermissionPatterns(r.grants)) assert.ok(isPermissionCode(c), `${r.code}: ${c}`);
  });
});

describe("hasPermission", () => {
  const user = { id: "u", roles: ["APPROVER"], grants: [grant("document:approve", { lifecycleStageId: "COST" }), grant("document:view")] };
  test("an unscoped grant applies everywhere", () => {
    assert.ok(hasPermission(user, "document:view", { lifecycleStageId: "RISK", departmentId: "IT" }));
  });
  test("a scoped grant applies only inside its scope", () => {
    assert.ok(hasPermission(user, "document:approve", { lifecycleStageId: "COST" }));
    assert.equal(hasPermission(user, "document:approve", { lifecycleStageId: "RISK" }), false);
  });
  test("without a scope any grant of the code counts (coarse route check)", () => {
    assert.ok(hasPermission(user, "document:approve"));
  });
  test("missing codes are denied; system administrators bypass grants", () => {
    assert.equal(hasPermission(user, "config:configure"), false);
    assert.ok(hasPermission({ id: "a", roles: ["SYSTEM_ADMIN"], grants: [] }, "config:configure", { departmentId: "X" }));
  });
});
