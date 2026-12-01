"use client";

import { MONTHLY_SLOTS, type Derived } from "@/lib/creators/logic";

/** The month a slot view talks about: this month, or next month once this one is nearly over. */
export function slotMonth(): string {
  const now = new Date();
  const target = now.getDate() >= 25 ? new Date(now.getFullYear(), now.getMonth() + 1, 1) : now;
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, "0")}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function monthLabel(month: string): string {
  return MONTHS[Number(month.slice(5)) - 1] ?? month;
}

export function bookedIn(rows: Derived[], month: string): Derived[] {
  return rows.filter((row) => row.lane === "slot" && row.creator.slot_month === month);
}

export function SlotMeter({ rows }: { rows: Derived[] }) {
  const month = slotMonth();
  const booked = bookedIn(rows, month).length;
  return (
    <div className="goal">
      <span>{monthLabel(month)} slots</span>
      <b>
        {booked} / {MONTHLY_SLOTS}
      </b>
      <span className="pips" aria-hidden="true">
        {Array.from({ length: MONTHLY_SLOTS }, (_, index) => (
          <u key={index} className={index < booked ? "on" : undefined} />
        ))}
      </span>
    </div>
  );
}
