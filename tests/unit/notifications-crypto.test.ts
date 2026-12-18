import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { fires } from "@/server/modules/notifications/reminders";
import { render } from "@/server/modules/notifications/render";
import { decryptSecret, encryptSecret } from "@/server/security/crypto";
import { rateLimit } from "@/server/security/rate-limit";

describe("reminder rules fire on the right days", () => {
  const rule = (triggerType: string, offsetDays: number, repeatEveryDays: number | null = null, maxRepeats: number | null = null) => ({ triggerType, offsetDays, repeatEveryDays, maxRepeats });
  test("before / on due", () => {
    assert.equal(fires(rule("BEFORE_DUE", 7), 7), "0");
    assert.equal(fires(rule("BEFORE_DUE", 7), 6), null);
    assert.equal(fires(rule("ON_DUE", 0), 0), "0");
  });
  test("after due repeats every n days up to the maximum, with a distinct key per day", () => {
    const r = rule("AFTER_DUE", 1, 2, 2);
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((d) => fires(r, -d)), ["d1", null, "d3", null, "d5", null, null]);
  });
  test("escalation fires once (same key every day)", () => {
    assert.equal(fires(rule("ESCALATION", 3), -3), "esc");
    assert.equal(fires(rule("ESCALATION", 3), -10), "esc");
    assert.equal(fires(rule("ESCALATION", 3), -2), null);
  });
});

describe("templates", () => {
  test("placeholders render; HTML mode escapes user-supplied text", () => {
    const ctx = { project: { name: "<script>alert(1)</script>" }, daysLeft: 3 };
    assert.equal(render("{{project.name}} in {{ daysLeft }} days", ctx), "<script>alert(1)</script> in 3 days");
    assert.equal(render("{{project.name}}", ctx, "html"), "&lt;script&gt;alert(1)&lt;/script&gt;");
    assert.equal(render("{{unknown.path}}|{{project}}", ctx), "|", "unknown and object values render empty");
  });
});

describe("secrets", () => {
  test("AES-GCM round trip; each encryption is unique; tampering is detected", () => {
    const a = encryptSecret("bot-token-123");
    assert.notEqual(a, encryptSecret("bot-token-123"));
    assert.ok(!a.includes("bot-token"));
    assert.equal(decryptSecret(a), "bot-token-123");
    const tampered = a.slice(0, -4) + (a.endsWith("AAAA") ? "BBBB" : "AAAA");
    assert.throws(() => decryptSecret(tampered));
  });
});

describe("rate limiter", () => {
  test("allows up to the limit, then reports when to retry", () => {
    const key = `t:${Math.random()}`;
    for (let i = 0; i < 3; i++) assert.ok(rateLimit(key, 3, 60_000).allowed);
    const v = rateLimit(key, 3, 60_000);
    assert.equal(v.allowed, false);
    assert.ok(v.retryAfterSeconds > 0 && v.retryAfterSeconds <= 60);
  });
});
