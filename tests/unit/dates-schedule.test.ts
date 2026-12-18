import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { addDays, daysBetween, effectiveStatus, parseDay, todayIn } from "@/server/domain/dates";
import { compareWbs, plannedFraction, scheduleProgress } from "@/server/modules/registers/schedule-math";

describe("dates", () => {
  test("today is the business-time-zone day, not the UTC day", () => {
    const lateUtc = new Date("2026-12-18T20:30:00Z"); // 03:30 on the 19th in Jakarta
    assert.equal(todayIn("Asia/Jakarta", lateUtc), "2026-12-19");
    assert.equal(todayIn("UTC", lateUtc), "2026-12-18");
  });
  test("day arithmetic across month and leap-year boundaries", () => {
    assert.equal(addDays("2028-02-28", 1), "2028-02-29");
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(daysBetween("2026-12-01", "2027-01-01"), 31);
  });
  test("effective status: overdue, pending window, and exemptions", () => {
    const today = "2026-12-18";
    assert.equal(effectiveStatus({ status: "DRAFT", dueDate: parseDay("2026-12-17") }, today), "OVERDUE");
    assert.equal(effectiveStatus({ status: "UNDER_REVIEW", dueDate: parseDay("2026-12-01") }, today), "UNDER_REVIEW");
    assert.equal(effectiveStatus({ status: "APPROVED", dueDate: parseDay("2026-12-01") }, today), "APPROVED");
    assert.equal(effectiveStatus({ status: "NOT_STARTED", dueDate: parseDay("2026-12-25") }, today, 7), "PENDING");
    assert.equal(effectiveStatus({ status: "NOT_STARTED", dueDate: parseDay("2026-12-26") }, today, 7), "NOT_STARTED");
    assert.equal(effectiveStatus({ status: "NOT_STARTED", dueDate: parseDay("2026-12-18") }, today), "PENDING", "due today is not yet overdue");
  });
});

describe("schedule math", () => {
  test("natural WBS order", () => {
    assert.deepEqual(["1.10", "2", "1.2", "1"].sort(compareWbs), ["1", "1.2", "1.10", "2"]);
  });
  test("planned fraction is linear and inclusive", () => {
    assert.equal(plannedFraction("2027-01-01", "2027-01-10", "2026-12-31"), 0);
    assert.equal(plannedFraction("2027-01-01", "2027-01-10", "2027-01-05"), 0.5);
    assert.equal(plannedFraction("2027-01-01", "2027-01-10", "2027-01-10"), 1);
  });
  test("progress counts weighted leaves only, ignores cancelled tasks, computes SPI", () => {
    const t = (id: string, parentId: string | null, weight: number, progressPct: number, status = "IN_PROGRESS") => ({ id, parentId, weight, progressPct, status, plannedStart: "2027-01-01", plannedEnd: "2027-01-10" });
    const r = scheduleProgress([t("p", null, 100, 0), t("a", "p", 3, 100), t("b", "p", 1, 0), t("c", "p", 5, 0, "CANCELLED")], "2027-01-05");
    assert.equal(r.taskCount, 2);
    assert.equal(r.actualPct, 75);
    assert.equal(r.plannedPct, 50);
    assert.equal(r.spi, 1.5);
  });
});
