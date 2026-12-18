import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { describe, test } from "node:test";
import { extensionList } from "@/server/modules/admin/admin.schema";
import { toCsv, toXlsx } from "@/server/modules/reports/export";
import type { Report } from "@/server/modules/reports/reports";
import { sanitizeFileName, validateUpload } from "@/server/storage/file-validation";

const rules = { allowedExtensions: ".pdf,.docx,.png", maxFileSizeMb: 1, globalMaxMb: 50 };

describe("upload validation", () => {
  test("accepts a file whose content matches its extension", () => {
    assert.equal(validateUpload("a.pdf", Buffer.from("%PDF-1.7 ..."), rules).mime, "application/pdf");
    assert.ok(validateUpload("a.docx", Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2]), rules).mime.includes("wordprocessingml"));
  });
  test("rejects renamed files, disallowed types, empty and oversized files", () => {
    assert.throws(() => validateUpload("a.pdf", Buffer.from("MZ\x90\x00"), rules), /does not match/);
    assert.throws(() => validateUpload("a.exe", Buffer.from("MZ"), rules), /Allowed file types/);
    assert.throws(() => validateUpload("a.xlsx", Buffer.from([0x50, 0x4b, 0x03, 0x04]), rules), /Allowed file types/);
    assert.throws(() => validateUpload("a.pdf", Buffer.alloc(0), rules), /empty/);
    assert.throws(() => validateUpload("a.pdf", Buffer.concat([Buffer.from("%PDF"), Buffer.alloc(1024 * 1024)]), rules), /1 MB/);
  });
  test("the smaller of the category and global limits applies", () => {
    assert.throws(() => validateUpload("a.pdf", Buffer.concat([Buffer.from("%PDF"), Buffer.alloc(2 * 1024 * 1024)]), { ...rules, maxFileSizeMb: 100, globalMaxMb: 2 }), /2 MB/);
  });
  test("file names lose paths and control characters", () => {
    assert.equal(sanitizeFileName("..\\..\\etc/passwd"), "passwd");
    assert.equal(sanitizeFileName('a"b<c>|d.pdf'), "a_b_c__d.pdf");
    assert.ok(sanitizeFileName("x".repeat(400) + ".pdf").endsWith(".pdf"));
  });
  test("category extension lists are normalised", () => {
    assert.equal(extensionList.parse(" PDF; .docx,pdf "), ".pdf,.docx");
    assert.equal(extensionList.safeParse("pdf,exe").success, false);
    assert.equal(extensionList.safeParse("").success, false);
  });
});

const report: Report = {
  name: "t",
  title: "Test",
  description: "",
  generatedAt: "2026-12-18T00:00:00Z",
  filters: {},
  columns: [
    { key: "name", label: "Name", type: "text" },
    { key: "amount", label: "Amount", type: "money" },
    { key: "due", label: "Due", type: "date" },
  ] as Report["columns"],
  rows: [
    { name: "=1+1", amount: -1500, due: "2026-12-31" },
    { name: '+cmd|"/c calc"!A1', amount: 0, due: null },
    { name: "@SUM(A1)", amount: 10, due: null },
    { name: 'Comma, "quote"', amount: 5, due: null },
  ] as Report["rows"],
  truncated: false,
};

describe("exports", () => {
  test("CSV: BOM, quoting, formula guard on text only, numbers keep their sign", () => {
    const buf = toCsv(report);
    assert.deepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    const text = buf.toString("utf8");
    assert.ok(text.includes(`"'=1+1"`) || text.includes(`'=1+1`));
    assert.ok(text.includes(`'+cmd`));
    assert.ok(text.includes(`'@SUM`));
    assert.ok(text.includes(`"Comma, ""quote"""`));
    assert.ok(text.includes("-1500"), "a negative number is not mistaken for a formula");
  });
  test("Excel: text is never a formula, money is numeric, dates are dates", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await toXlsx(report, "tester", "Asia/Jakarta")) as unknown as ArrayBuffer);
    const sheet = wb.worksheets[0]!;
    let formulas = 0;
    sheet.eachRow((r) => r.eachCell((c) => void (c.formula ? formulas++ : 0)));
    assert.equal(formulas, 0);
    const header = (sheet.getRow(1).values as unknown[]).map(String);
    const col = (label: string) => header.indexOf(label);
    assert.equal(typeof sheet.getRow(2).getCell(col("Amount")).value, "number");
    assert.ok(sheet.getRow(2).getCell(col("Due")).value instanceof Date);
    assert.ok(wb.worksheets.some((w) => w.name === "About"));
  });
});
