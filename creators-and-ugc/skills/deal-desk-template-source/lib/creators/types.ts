export type CreatorStage =
  | "listed"
  | "sent"
  | "replied"
  | "quoted"
  | "won"
  | "slot"
  | "live"
  | "parked";

export type CreatorGate = "pass" | "maybe" | "unscreened";
export type CreatorSource = "comp" | "adj" | "owner" | "agency" | "list" | "cover" | "none";
export type CreatorDecision = "must" | "backup" | "drop";
export type CheckStatus = "full_pass" | "basic_pass" | "failed" | "unchecked";
export type OutreachCall = "pending" | "send" | "skip";
export type SlotStep = "contract" | "payment" | "brief" | "script" | "live" | "recap";

/** One video in the snapshot taken when the channel was looked up. */
export interface RecentVideo {
  id: string;
  title: string;
  /** YYYY-MM-DD */
  published: string;
  views: number | null;
}

/** One YouTuber as the UI reads it. Dates are YYYY-MM-DD strings. */
export interface Creator {
  id: string;
  name: string;
  channel_url: string | null;
  agency: string | null;
  category: string | null;
  source_type: CreatorSource | null;
  source_detail: string | null;
  subscribers: number | null;
  median_views: number | null;
  views_measured_on: string | null;
  stage: CreatorStage;
  gate: CreatorGate | null;
  quote_usd: number | null;
  agreed_usd: number | null;
  rate_card: string | null;
  round_no: number;
  next_step: string | null;
  next_due: string | null;
  last_contacted: string | null;
  decision: CreatorDecision | null;
  slot_month: string | null;
  slot_step: SlotStep | null;
  reopen_on: string | null;
  video_url: string | null;
  published_on: string | null;
  real_views: number | null;
  signups: number | null;
  notes: string | null;
  check_status: CheckStatus;
  check_note: string | null;
  thread_url: string | null;
  email: string | null;
  replied_on: string | null;
  channel_id: string | null;
  avatar_url: string | null;
  recent_videos: RecentVideo[];
  videos_checked_on: string | null;
  /** They wrote back and nobody has picked a status for it yet. Shows under Today. */
  reply_pending: boolean;
  reply_pending_on: string | null;
  /** Whether to send the first email: pending waits for a call under Today. */
  outreach_call: OutreachCall | null;
  outreach_called_on: string | null;
  /** One or two sentences on what the channel is about. */
  content_note: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export type CreatorPatch = Partial<Omit<Creator, "id" | "created_at" | "updated_at">>;

export interface CreatorRecordResponse {
  entity_id: string;
  record_id: string;
  data: Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
}

export interface CreatorListResponse {
  entity_id: string;
  records: CreatorRecordResponse[];
  pagination: { limit: number; has_more: boolean };
}
