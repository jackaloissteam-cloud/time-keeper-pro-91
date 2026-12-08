import { test } from "node:test";
import assert from "node:assert/strict";

import { calcTotals, defaultSettings, isFinalTimeRange, monthOverview, parseTimeRange, previousMonth, type Entry } from "./timesheet";

const entry = (start: string, end: string): Entry => ({
  id: start,
  date: "2026-09-01",
  start,
  end,
  breakMinutes: 0,
  note: "",
});

test("Ein positiver Übertrag wird nicht erneut ausgezahlt", () => {
  const totals = calcTotals([entry("07:00", "15:00")], { ...defaultSettings, capHours: 43 }, 40);
  assert.equal(totals.totalHours, 8);
  assert.equal(totals.baseHours, 8);
  assert.equal(totals.overtimeHours, 0);
  assert.equal(totals.totalPay, 111.20);
  assert.equal(totals.balanceHours, 5);
});

test("12-Euro-Stunden entstehen nur durch Wachstum des positiven Saldos", () => {
  const totals = calcTotals([entry("00:00", "23:00"), entry("00:00", "22:00")], { ...defaultSettings, capHours: 43 }, 2);
  assert.equal(totals.totalHours, 45);
  assert.equal(totals.baseHours, 43);
  assert.equal(totals.overtimeHours, 2);
  assert.equal(totals.balanceHours, 4);
  assert.equal(totals.totalPay, 621.70);
});

test("Minusstunden aus Vormonaten werden zuerst ausgeglichen", () => {
  const totals = calcTotals([entry("00:00", "23:00"), entry("00:00", "23:00"), entry("00:00", "02:00")], { ...defaultSettings, capHours: 43 }, -5);
  assert.equal(totals.totalHours, 48);
  assert.equal(totals.baseHours, 48);
  assert.equal(totals.overtimeHours, 0);
  assert.equal(totals.balanceHours, 0);
  assert.equal(totals.totalPay, 667.20);
});

test("Nach Ausgleich von Minusstunden werden nur verbleibende Plus-Stunden berechnet", () => {
  const totals = calcTotals([entry("00:00", "23:00"), entry("00:00", "23:00"), entry("00:00", "04:00")], { ...defaultSettings, capHours: 43 }, -5);
  assert.equal(totals.totalHours, 50);
  assert.equal(totals.baseHours, 48);
  assert.equal(totals.overtimeHours, 2);
  assert.equal(totals.balanceHours, 2);
  assert.equal(totals.totalPay, 691.20);
});

test("Ein Monat ohne Arbeitszeit erzeugt keine zusätzlichen Minusstunden", () => {
  const totals = calcTotals([], { ...defaultSettings, capHours: 43 }, -5);
  assert.equal(totals.totalHours, 0);
  assert.equal(totals.overtimeHours, 0);
  assert.equal(totals.totalPay, 0);
  assert.equal(totals.balanceHours, -5);
});

test("Ohne Übertrag bleibt die 43-Stunden-Regel unverändert", () => {
  const totals = calcTotals([entry("07:00", "15:00")], defaultSettings);
  assert.equal(totals.totalHours, 8);
  assert.equal(totals.overtimeHours, 0);
  assert.equal(totals.balanceHours, -35);
});

test("previousMonth stays within the year", () => {
  assert.equal(previousMonth("2026-09"), "2026-08");
});

test("previousMonth crosses the year boundary", () => {
  assert.equal(previousMonth("2026-01"), "2025-12");
});

test("parseTimeRange akzeptiert Punkt als Minuten-Trennzeichen", () => {
  assert.deepEqual(parseTimeRange("9.15-15.25"), { start: "09:15", end: "15:25" });
  assert.deepEqual(parseTimeRange("7,30-15"), { start: "07:30", end: "15:00" });
  assert.deepEqual(parseTimeRange("9.15 – 15.25"), { start: "09:15", end: "15:25" });
});

test("Endzeit ohne Minuten wird noch nicht übernommen (12 → 12.15 möglich)", () => {
  assert.equal(isFinalTimeRange("9.00-12"), false);
  assert.equal(isFinalTimeRange("9.00-12.1"), false);
  assert.equal(isFinalTimeRange("9.00-12.15"), true);
});

test("iPhone akzeptiert 8:00-16:00 und Komma-Eingabe mit Minuten", () => {
  assert.deepEqual(parseTimeRange("8:00-16:00"), { start: "08:00", end: "16:00" });
  assert.deepEqual(parseTimeRange("8,00-16,15"), { start: "08:00", end: "16:15" });
});

test("Jahresübersicht führt den Saldo automatisch von Monat zu Monat", () => {
  const rows = monthOverview({
    "2026-08": { entries: [entry("00:00", "23:00"), entry("00:00", "22:00")] },
    "2026-09": { entries: [entry("08:00", "16:00")] },
    "2025-09": { entries: [entry("00:00", "23:00")] },
  }, { ...defaultSettings, month: "2026-09" });
  assert.equal(rows.length, 12);
  const august = rows.find((row) => row.month === "2026-08");
  const september = rows.find((row) => row.month === "2026-09");
  assert.ok(august && september);
  assert.equal(august.overtimeHours, 2);
  assert.equal(august.balanceHours, 2);
  assert.equal(august.totalPay, 621.70);
  assert.equal(september.workedHours, 8);
  assert.equal(september.carryOverHours, 2);
  assert.equal(september.totalHours, 8);
  assert.equal(september.balanceHours, -33);
  assert.equal(september.overtimeHours, 0);
  assert.equal(rows.reduce((sum, row) => sum + row.workedHours, 0), 53);
});
