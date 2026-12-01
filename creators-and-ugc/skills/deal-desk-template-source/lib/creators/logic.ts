import type { CheckStatus, Creator, CreatorPatch, CreatorSource, SlotStep } from "@/lib/creators/types";

/** The price line agreed in the workflow thread. Change it here, in one place. */
export const TARGET_CPM = 200;
export const TIER_A_MAX = 1.2;
export const TIER_B_MAX = 2.5;
export const MONTHLY_SLOTS = 3;

export type Tier = "A" | "B" | "C";
/** Where a creator shows up in the UI. */
export type Lane =
  | "pool"
  | "sent"
  | "replied"
  | "untiered"
  | "A"
  | "B"
  | "C"
  | "parked"
  | "won"
  | "slot"
  | "live";

export interface Derived {
  creator: Creator;
  target: number | null;
  mult: number | null;
  tier: Tier | null;
  lane: Lane;
  /** Stored next step, or the rule's suggestion when none is stored. */
  nextStep: string;
  nextIsSuggested: boolean;
  why: string;
  due: string | null;
  dueIsSuggested: boolean;
  late: boolean;
  lateDays: number | null;
  offer: number | null;
  /** Round 2 ("each side gives a little"): halfway between our first counter and their price. */
  midOffer: number | null;
}

export const LANE_LABEL: Record<Lane, string> = {
  pool: "Candidate pool",
  sent: "Contacted",
  replied: "Replied, waiting for a quote",
  untiered: "Not tiered",
  A: "Tier A",
  B: "Tier B",
  C: "Tier C",
  parked: "Revisit later",
  won: "Agreed, not scheduled",
  slot: "This month's slots",
  live: "Live",
};

export const SOURCE_LABEL: Record<CreatorSource, string> = {
  comp: "Sponsored by a competitor",
  adj: "Sponsored by an adjacent tool",
  owner: "Business-owner channel",
  agency: "Submitted by an agency",
  list: "From a list",
  cover: "Covered us",
  none: "No source",
};

export const CHECK_LABEL: Record<CheckStatus, string> = {
  full_pass: "Full check passed",
  basic_pass: "Free pre-check only",
  failed: "Failed fake-views check",
  unchecked: "Fake views not checked",
};

export const GATE_LABEL = { pass: "Passed three checks", maybe: "Weak audience, maybe", unscreened: "Not screened" } as const;

export const SLOT_STEPS: ReadonlyArray<readonly [SlotStep, string]> = [
  ["contract", "Contract"],
  ["payment", "Payment"],
  ["brief", "Brief"],
  ["script", "Script"],
  ["live", "Live"],
  ["recap", "7-day recap"],
];

export const CATEGORIES = [
  "AI automation",
  "AI tool reviews",
  "Productivity",
  "Sales and marketing",
  "Business and founders",
  "E-commerce",
  "Development",
] as const;

export function todayIso(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function currentMonth(): string {
  return todayIso().slice(0, 7);
}

function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

function dayDiff(fromIso: string, toIso: string): number {
  const parse = (iso: string) => {
    const [year, month, day] = iso.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((parse(toIso) - parse(fromIso)) / 86_400_000);
}

export function money(value: number | null | undefined): string {
  if (value == null) return "";
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

export function count(value: number | null | undefined): string {
  if (value == null) return "";
  return Math.round(value).toLocaleString("en-US");
}

/** A short number for tight spaces: 950, 62.1K, 1.2M. */
export function compact(value: number | null | undefined): string {
  if (value == null) return "";
  const abs = Math.abs(value);
  const short = (scaled: number, unit: string) =>
    `${scaled >= 100 ? Math.round(scaled) : Number(scaled.toFixed(1))}${unit}`;
  if (abs >= 999_500) return short(value / 1_000_000, "M");
  if (abs >= 1_000) return short(value / 1_000, "K");
  return count(value);
}

export function subscribersText(value: number | null): string {
  if (!value) return "";
  return `${compact(value)} subscribers`;
}

export function shortDate(iso: string | null): string {
  if (!iso) return "";
  return iso.slice(5);
}

export function derive(creator: Creator, today: string = todayIso()): Derived {
  const target = creator.median_views ? (creator.median_views * TARGET_CPM) / 1000 : null;
  const mult = target && creator.quote_usd ? creator.quote_usd / target : null;
  const failedCheck = creator.check_status === "failed";
  const priceTier: Tier | null = mult == null ? null : mult <= TIER_A_MAX ? "A" : mult <= TIER_B_MAX ? "B" : "C";
  // A creator who failed the fake-views check is never tier A or B, whatever the price.
  const tier: Tier | null = failedCheck && creator.stage === "quoted" ? "C" : priceTier;

  let lane: Lane;
  switch (creator.stage) {
    case "listed":
      lane = "pool";
      break;
    case "sent":
      lane = "sent";
      break;
    case "replied":
      lane = "replied";
      break;
    case "quoted":
      lane = tier ?? "untiered";
      break;
    case "parked":
      lane = "parked";
      break;
    case "won":
      lane = "won";
      break;
    case "slot":
      lane = "slot";
      break;
    default:
      lane = "live";
  }

  const quote = creator.quote_usd;
  const offer = target ? (quote ? Math.min(quote, Math.max(target, quote * 0.3)) : target) : null;
  const midOffer = offer && quote && quote > offer ? Math.round((offer + quote) / 2) : null;
  const round = creator.round_no ?? 0;

  let suggestion = "";
  let why = "";
  let gap: number | null = null;
  switch (lane) {
    case "pool":
      if (creator.gate === "pass") {
        suggestion = "Send the first email";
        why = "Passed the three checks; no price in the first email";
      } else if (creator.gate === "maybe") {
        suggestion = "Your call: send or skip";
        why = "Weak audience";
      } else {
        suggestion = "Run the three checks first";
        why = "Not screened yet";
      }
      break;
    case "sent":
      suggestion = "Follow up if no reply";
      why = "Second email on day 3, last nudge on day 7";
      gap = 3;
      break;
    case "replied":
      suggestion = "Ask for a quote";
      why = "3 business days after their reply";
      gap = 4;
      break;
    case "untiered":
      suggestion = creator.median_views ? "Get their quote" : "Measure median views first";
      why = "Missing numbers, cannot tier";
      gap = 3;
      break;
    case "A":
      suggestion = "Move to contract";
      why = `Quote within ${TIER_A_MAX}x the target price`;
      gap = 1;
      break;
    case "B":
      suggestion =
        round === 0
          ? `Counter at the CPM target: ${money(offer)}`
          : round === 1
            ? `Round 2: meet halfway at ${midOffer ? money(midOffer) : "the midpoint"}`
            : round === 2
              ? "Round 3: accept a 6 to 8 minute integration, then counter"
              : round === 3
                ? "Round 4: ask the approver to decide the price"
                : "Wait for their answer at the approver's price; pause if no deal";
      why = round === 0 ? "Reason: early-stage company, limited budget, want to test one video first" : `Rounds so far: ${round}`;
      gap = 4;
      break;
    case "C":
      suggestion = failedCheck ? "Failed the fake-views check; hold off" : "Try another format once; if no, mark revisit later";
      why = failedCheck ? creator.check_note || "Failed the fake-views check" : `Over ${TIER_B_MAX}x the target price`;
      gap = 4;
      break;
    case "parked":
      suggestion = "Look again on the reopen date";
      why = "Write down the price gap and the reopen date";
      break;
    case "won":
      suggestion = "Book a slot";
      why = "Agreed, month not set yet";
      gap = 7;
      break;
    default:
      break;
  }

  const stored = creator.next_step?.trim() ?? "";
  const nextStep = stored || suggestion;

  let due: string | null = null;
  let dueIsSuggested = false;
  if (creator.next_due) due = creator.next_due;
  else if (lane === "parked") due = creator.reopen_on;
  else if (lane === "pool") {
    if (creator.gate === "pass") {
      due = today;
      dueIsSuggested = true;
    }
  } else if (gap != null && creator.last_contacted) {
    due = addDays(creator.last_contacted, gap);
    dueIsSuggested = true;
  }

  const tracked = lane !== "pool" && lane !== "live" && lane !== "slot";
  const late = tracked && (due == null ? lane !== "parked" : due < today);
  const lateDays = due ? dayDiff(due, today) : null;

  return {
    creator,
    target,
    mult,
    tier,
    lane,
    nextStep,
    nextIsSuggested: !stored,
    why,
    due,
    dueIsSuggested,
    late,
    lateDays,
    offer,
    midOffer,
  };
}

/** First screen before outreach: the three gates plus the free fake-views screen. */
export type Screen = "pass" | "fail" | "todo";
export const SCREEN_LABEL: Record<Screen, string> = { pass: "Passed", fail: "Failed", todo: "Not finished" };

export function screenOf(creator: Creator): Screen {
  if (creator.check_status === "failed") return "fail";
  const checked = creator.check_status === "basic_pass" || creator.check_status === "full_pass";
  return creator.gate === "pass" && checked ? "pass" : "todo";
}

export function screenDetail(creator: Creator): string {
  return `${GATE_LABEL[creator.gate ?? "unscreened"]}, ${CHECK_LABEL[creator.check_status]}`;
}

const AFTER_FIRST_EMAIL: readonly string[] = ["sent", "replied", "quoted", "won", "slot", "live"];
const AFTER_REPLY: readonly string[] = ["replied", "quoted", "won", "slot", "live"];

/** Has anyone emailed this YouTuber. */
export function wasEmailed(creator: Creator): boolean {
  return (
    AFTER_FIRST_EMAIL.includes(creator.stage) ||
    Boolean(creator.last_contacted) ||
    Boolean(creator.replied_on) ||
    creator.quote_usd != null
  );
}

/** Have they written back. */
export function hasReplied(creator: Creator): boolean {
  return AFTER_REPLY.includes(creator.stage) || Boolean(creator.replied_on) || creator.quote_usd != null;
}

export type Contact = "none" | "waiting" | "replied";
export const CONTACT_LABEL: Record<Contact, string> = { none: "Not emailed", waiting: "No reply yet", replied: "Replied" };

export function contactOf(creator: Creator): Contact {
  if (hasReplied(creator)) return "replied";
  return wasEmailed(creator) ? "waiting" : "none";
}

const CATEGORY_TONE: Record<string, number> = {
  "AI automation": 0,
  "AI tool reviews": 1,
  Productivity: 2,
  "Sales and marketing": 3,
  "Business and founders": 4,
  "E-commerce": 5,
  Development: 6,
};

/** A stable colour slot (0 to 7) for a category, so the same field always has the same colour. */
export function categoryTone(category: string | null): number | null {
  if (!category) return null;
  const known = CATEGORY_TONE[category];
  if (known != null) return known;
  let hash = 0;
  for (const char of category) hash = (hash * 31 + char.charCodeAt(0)) % 997;
  return hash % 8;
}

export function videoThumb(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
}

export function videoUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export function viewsShort(value: number | null): string {
  return compact(value);
}

/** Given up on: marked drop. Hidden from the roster and In talks unless asked for. */
export function isAbandoned(creator: Creator): boolean {
  return creator.decision === "drop";
}

/**
 * The same statuses the room uses in thread titles (`<emoji> <name> · <status>`),
 * so a YouTuber reads the same here and in their thread.
 */
export type RoomStatus = "pool" | "sent" | "waiting_quote" | "quote_in" | "haggling" | "confirmed" | "paused" | "dropped" | "live";

export const ROOM_STATUS: Record<RoomStatus, { emoji: string; label: string }> = {
  pool: { emoji: "", label: "Candidate" },
  sent: { emoji: "✉️", label: "Waiting for reply" },
  waiting_quote: { emoji: "⏳", label: "Waiting for their quote" },
  quote_in: { emoji: "📩", label: "Quote in, our reply due" },
  haggling: { emoji: "🔨", label: "Negotiating" },
  confirmed: { emoji: "✅", label: "Deal confirmed" },
  paused: { emoji: "⏸️", label: "Paused" },
  dropped: { emoji: "⛔", label: "Dropped" },
  live: { emoji: "", label: "Live" },
};

export function roomStatusOf(creator: Creator): RoomStatus {
  if (creator.decision === "drop") return "dropped";
  switch (creator.stage) {
    case "listed":
      return "pool";
    case "sent":
      return "sent";
    case "replied":
      return "waiting_quote";
    case "quoted":
      return (creator.round_no ?? 0) > 0 ? "haggling" : "quote_in";
    case "won":
    case "slot":
      return "confirmed";
    case "parked":
      return "paused";
    default:
      return "live";
  }
}

export function roomStatusText(creator: Creator): string {
  const status = ROOM_STATUS[roomStatusOf(creator)];
  return status.emoji ? `${status.emoji} ${status.label}` : status.label;
}

/** On the roster: everyone we have emailed. Candidates nobody wrote to stay out. */
export function onRoster(creator: Creator): boolean {
  return wasEmailed(creator);
}

/** They wrote back and nobody has picked a status yet. */
export function needsReplyCall(creator: Creator): boolean {
  return creator.reply_pending && !isAbandoned(creator);
}

/** A candidate waiting for a send or skip call. */
export function needsOutreachCall(creator: Creator): boolean {
  return creator.outreach_call === "pending" && creator.stage === "listed" && !isAbandoned(creator);
}

/** Send was picked and the first email has not gone out yet. */
export function waitingToSend(creator: Creator): boolean {
  return creator.outreach_call === "send" && creator.stage === "listed" && !isAbandoned(creator);
}

/** The statuses offered when a reply comes in, in the order the room uses them. */
export const CALL_STATUSES: readonly RoomStatus[] = [
  "waiting_quote",
  "quote_in",
  "haggling",
  "confirmed",
  "paused",
  "dropped",
];

/** The fields that put a YouTuber into one room status. Picking one also clears the pending reply. */
export function patchForStatus(creator: Creator, status: RoomStatus): CreatorPatch {
  const patch: CreatorPatch = { reply_pending: false };
  if (status === "dropped") {
    patch.decision = "drop";
    return patch;
  }
  if (creator.decision === "drop") patch.decision = null;
  switch (status) {
    case "waiting_quote":
      patch.stage = "replied";
      break;
    case "quote_in":
      patch.stage = "quoted";
      patch.round_no = 0;
      break;
    case "haggling":
      patch.stage = "quoted";
      patch.round_no = Math.max(1, creator.round_no ?? 0);
      break;
    case "confirmed":
      if (creator.stage !== "slot") patch.stage = "won";
      break;
    case "paused":
      patch.stage = "parked";
      break;
    default:
      break;
  }
  return patch;
}

const EMAIL_KINDS: readonly string[] = ["email_sent", "email_received", "quote", "counter", "agreed"];

/** The date of the latest email either way, from the record and its follow-up entries. */
export function lastEmailOn(
  creator: Creator,
  activities: ReadonlyArray<{ kind: string; happened_on: string }> = [],
): string | null {
  let latest: string | null = null;
  const consider = (date: string | null | undefined) => {
    if (date && (!latest || date > latest)) latest = date.slice(0, 10);
  };
  consider(creator.last_contacted);
  consider(creator.replied_on);
  for (const activity of activities) {
    if (EMAIL_KINDS.includes(activity.kind)) consider(activity.happened_on);
  }
  return latest;
}

/** How long ago a date was, in the words the tables use. */
export function agoText(iso: string, today: string = todayIso()): string {
  const days = dayDiff(iso, today);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

export function subsShort(value: number | null): string {
  if (!value) return "";
  return compact(value);
}

/** A channel link as short text: the handle when there is one. */
export function channelLabel(url: string): string {
  const handle = url.match(/@[^/?#]+/);
  if (handle) return decodeURIComponent(handle[0]);
  return url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
}

/** The statuses shown under In talks, in order. */
export const TALK_STATUSES: readonly RoomStatus[] = ["waiting_quote", "quote_in", "haggling", "confirmed", "paused"];

/** Where a YouTuber sits under In talks: on the roster, wrote back, still in play. Null when not there. */
export function talkStatusOf(creator: Creator): RoomStatus | null {
  if (isAbandoned(creator) || !hasReplied(creator)) return null;
  const status = roomStatusOf(creator);
  // A reply logged without the stage being moved still counts as a reply.
  if (status === "sent" || status === "pool") return creator.quote_usd != null ? "quote_in" : "waiting_quote";
  return TALK_STATUSES.includes(status) ? status : null;
}
