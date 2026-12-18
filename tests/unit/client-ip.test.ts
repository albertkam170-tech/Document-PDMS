import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { clientIp } from "@/server/http/handler";

const req = (h: Record<string, string>) => ({ headers: new Headers(h) });

describe("clientIp", () => {
  test("behind one proxy (ALB) the address it appended wins over a spoofed one", () => {
    assert.equal(clientIp(req({ "x-forwarded-for": "6.6.6.6, 203.0.113.7" }), 1), "203.0.113.7");
  });
  test("a rotating spoofed prefix does not change the result", () => {
    for (const fake of ["1.1.1.1", "2.2.2.2, 3.3.3.3", ""]) {
      const chain = [fake, "203.0.113.7"].filter(Boolean).join(", ");
      assert.equal(clientIp(req({ "x-forwarded-for": chain }), 1), "203.0.113.7");
    }
  });
  test("two proxies (CloudFront + ALB) take the second entry from the right", () => {
    assert.equal(clientIp(req({ "x-forwarded-for": "6.6.6.6, 203.0.113.7, 10.0.1.5" }), 2), "203.0.113.7");
  });
  test("a chain shorter than the hop count falls back to its first entry", () => {
    assert.equal(clientIp(req({ "x-forwarded-for": "203.0.113.7" }), 2), "203.0.113.7");
  });
  test("hops = 0 ignores X-Forwarded-For", () => {
    assert.equal(clientIp(req({ "x-forwarded-for": "6.6.6.6", "x-real-ip": "198.51.100.2" }), 0), "198.51.100.2");
    assert.equal(clientIp(req({ "x-forwarded-for": "6.6.6.6" }), 0), null);
  });
});
