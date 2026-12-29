import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const entrySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  start: z.string().max(5),
  end: z.string().max(5),
  breakMinutes: z.number().finite().min(0).max(1440),
  note: z.string().max(2000),
  hours: z.number().finite().nullable(),
});

const monthSchema = z.object({
  month: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/),
  entries: z.array(entrySchema).max(31),
  workedHours: z.number().finite(),
  carryOverHours: z.number().finite(),
  balanceHours: z.number().finite(),
  baseHours: z.number().finite(),
  overtimeHours: z.number().finite(),
  totalPay: z.number().finite(),
});

const inputSchema = z.object({
  months: z.array(monthSchema).min(1).max(12),
});

export const summarizeTimesheetMonths = createServerFn({ method: "POST" })
  .inputValidator((data) => inputSchema.parse(data))
  .handler(async ({ data }) => {
    const { summarizeMonths } = await import("./timesheet-summaries.server");
    return summarizeMonths(data);
  });
