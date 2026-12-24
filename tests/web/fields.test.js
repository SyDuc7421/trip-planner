import assert from "node:assert/strict";
import test from "node:test";

globalThis.document = { addEventListener() {} };
globalThis.addEventListener = () => {};
const { addDays, addMonths, monthCells } = await import("../../public/fields.js");

test("lịch bắt đầu từ thứ hai và đủ ngày trong tháng", () => {
  const jan = monthCells("2027-01-15"); // 01/01/2027 là thứ sáu
  assert.equal(jan.indexOf("2027-01-01"), 4);
  assert.equal(jan.filter(Boolean).length, 31);
  assert.equal(monthCells("2028-02-01").at(-1), "2028-02-29");
});

test("cộng ngày, cộng tháng qua cuối năm và cuối tháng", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addMonths("2027-01-31", 1), "2027-02-28");
  assert.equal(addMonths("2027-01-10", -1), "2026-12-10");
});
