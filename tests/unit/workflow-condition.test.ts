import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { conditionSchema, describeCondition, evaluateCondition, type Condition } from "@/server/modules/workflows/workflow-condition";

describe("workflow conditions", () => {
  const ctx = { "project.budgetAmount": 750_000_000, "project.priority": "HIGH", "stage.code": "COST", "project.categoryCode": null };
  test("numeric comparisons", () => {
    assert.ok(evaluateCondition({ field: "project.budgetAmount", op: "gte", value: 500_000_000 }, ctx));
    assert.equal(evaluateCondition({ field: "project.budgetAmount", op: "lt", value: 500_000_000 }, ctx), false);
  });
  test("text comparisons ignore case; in / nin", () => {
    assert.ok(evaluateCondition({ field: "project.priority", op: "eq", value: "high" }, ctx));
    assert.ok(evaluateCondition({ field: "stage.code", op: "in", value: ["SCOPE", "COST"] }, ctx));
    assert.ok(evaluateCondition({ field: "stage.code", op: "nin", value: ["RISK"] }, ctx));
  });
  test("a missing value is only true for exists=false-style operators", () => {
    assert.equal(evaluateCondition({ field: "project.categoryCode", op: "eq", value: "IT" }, ctx), false);
    assert.equal(evaluateCondition({ field: "project.categoryCode", op: "exists" }, ctx), false);
    assert.ok(evaluateCondition({ field: "project.categoryCode", op: "ne", value: "IT" }, ctx));
    assert.equal(evaluateCondition({ field: "project.budgetAmount", op: "gt", value: 1 }, {}), false);
  });
  test("all / any / not", () => {
    const c: Condition = { all: [{ field: "stage.code", op: "eq", value: "COST" }, { any: [{ field: "project.priority", op: "eq", value: "LOW" }, { not: { field: "project.budgetAmount", op: "lt", value: 1 } }] }] };
    assert.ok(evaluateCondition(c, ctx));
    assert.ok(describeCondition(c).length > 10);
  });
  test("the schema rejects unknown fields and operators", () => {
    assert.equal(conditionSchema.safeParse({ field: "user.password", op: "eq", value: "x" }).success, false);
    assert.equal(conditionSchema.safeParse({ field: "stage.code", op: "regex", value: ".*" }).success, false);
    assert.equal(conditionSchema.safeParse({ all: [] }).success, false);
  });
});
