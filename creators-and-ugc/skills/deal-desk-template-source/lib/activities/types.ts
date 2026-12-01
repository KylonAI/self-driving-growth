export type ActivityKind =
  | "email_sent"
  | "email_received"
  | "quote"
  | "counter"
  | "agreed"
  | "call"
  | "note";

export const ACTIVITY_KINDS: readonly ActivityKind[] = [
  "email_sent",
  "email_received",
  "quote",
  "counter",
  "agreed",
  "call",
  "note",
];

export const ACTIVITY_LABEL: Record<ActivityKind, string> = {
  email_sent: "We emailed",
  email_received: "They replied",
  quote: "Their quote",
  counter: "Our counter-offer",
  agreed: "Agreed",
  call: "Call",
  note: "Note",
};

/** What recording each kind changes on the YouTuber, shown next to the form. */
export const ACTIVITY_EFFECT: Record<ActivityKind, string> = {
  email_sent: "Sets last contacted to this day; someone not emailed before joins the List.",
  email_received: "Records the reply date; someone who had not replied before moves to In talks.",
  quote: "With an amount, updates their quote and moves to Quoted.",
  counter: "Adds one negotiation round and sets last contacted to this day.",
  agreed: "With an amount, updates the agreed price and moves to Agreed, not scheduled.",
  call: "Sets last contacted to this day.",
  note: "Logs the entry only; changes nothing else.",
};

/** One follow-up entry as the UI reads it. */
export interface Activity {
  id: string;
  creator_id: string;
  kind: ActivityKind;
  happened_on: string;
  summary: string | null;
  amount_usd: number | null;
  author: string | null;
  created_at: string | null;
}

export interface ActivityRecordResponse {
  entity_id: string;
  record_id: string;
  data: Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
}

export interface ActivityListResponse {
  entity_id: string;
  records: ActivityRecordResponse[];
  pagination: { limit: number; has_more: boolean };
}
