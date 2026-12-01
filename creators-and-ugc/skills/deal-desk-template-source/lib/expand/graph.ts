/**
 * The sourcing network behind the Sourcing page: the four ways we look for YouTubers, the fields and
 * brands under each, and every YouTuber hanging off the ones that led to them.
 * Pure data, no React, so it can be checked outside the App.
 */

export type Direction = "field" | "comp" | "adj" | "skool";

/** How far a YouTuber has got, coarse enough to read as one colour. */
export type Progress = "pool" | "sent" | "talking" | "won" | "live" | "out";

export const DIRECTIONS: ReadonlyArray<{ id: Direction; label: string }> = [
  { id: "field", label: "Field" },
  { id: "comp", label: "Competitor sponsorships" },
  { id: "adj", label: "Related product sponsorships" },
  { id: "skool", label: "Skool communities" },
];

export const PROGRESS: ReadonlyArray<{ id: Progress; label: string }> = [
  { id: "pool", label: "Candidate, not sent" },
  { id: "sent", label: "Sent, waiting for reply" },
  { id: "talking", label: "Replied, in talks" },
  { id: "won", label: "Deal confirmed" },
  { id: "live", label: "Live" },
  { id: "out", label: "Dropped or skipped" },
];

/** The nine fields the daily search runs on. Replace them with your own. */
export const FIELDS = [
  "Owners running a business with AI",
  "Office automation",
  "Finance",
  "Marketing and ads",
  "E-commerce",
  "Small business sites and tool tutorials",
  "Non-English channels",
  "Running a company",
  "Productivity and SaaS tools",
] as const;

const UNSORTED = "No field";

/** Competitors whose sponsored YouTubers we look up. Replace these placeholders with real brand names. */
export const COMPETITORS = ["Competitor A", "Competitor B", "Competitor C"] as const;

/** Related products (for example tools your customers connect) whose sponsored YouTubers we look up. */
export const RELATED = [
  "n8n",
  "Notion",
  "HighLevel",
  "HubSpot",
  "Asana",
  "ClickUp",
  "Xero",
  "QuickBooks",
  "Calendly",
  "Slack",
] as const;

/** Tools that turn up in source notes without being on the agreed list. Drawn only when someone has them. */
const RELATED_SEEN = ["Zapier", "Shopify", "Framer"] as const;

/** Other spellings a brand shows up under in source notes. */
const ALIASES: Record<string, readonly string[]> = {
  HighLevel: ["GoHighLevel", "HighLevel", "GHL"],
};

function mentions(text: string, brand: string): boolean {
  const names = ALIASES[brand] ?? [brand];
  return names.some((name) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^A-Za-z0-9])${escaped}([^A-Za-z0-9]|$)`, "i").test(text);
  });
}

/**
 * Which of the nine fields a free-text category belongs to. Categories that fit none of them
 * (tool reviews, developer channels) keep their own name and are marked as outside the nine.
 */
export function fieldOf(category: string | null): { name: string; listed: boolean } {
  const text = (category ?? "").trim();
  if (!text) return { name: UNSORTED, listed: false };
  // Whole words, case-insensitive; a plural "s" or "es" also counts ("review" matches "reviews").
  const has = (...words: string[]) =>
    words.some((word) =>
      new RegExp(`(^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(s|es)?([^a-z0-9]|$)`, "i").test(text),
    );
  if (has("Japanese", "non-English", "language")) return { name: "Non-English channels", listed: true };
  if (has("e-commerce", "ecommerce", "Shopify")) return { name: "E-commerce", listed: true };
  if (has("finance", "accounting", "bookkeeping", "QuickBooks", "Xero")) return { name: "Finance", listed: true };
  if (has("website", "site builder", "no-code")) return { name: "Small business sites and tool tutorials", listed: true };
  if (has("marketing", "ads", "SEO", "lead gen", "sales")) return { name: "Marketing and ads", listed: true };
  if (has("productivity", "SaaS", "knowledge management")) return { name: "Productivity and SaaS tools", listed: true };
  if (has("office", "Excel", "Microsoft")) return { name: "Office automation", listed: true };
  if (has("development", "developer", "engineering", "coding")) return { name: "Development", listed: false };
  if (has("review", "tested", "tech news", "tutorial")) return { name: "AI tool reviews", listed: false };
  if (has("AI", "automation")) return { name: "Owners running a business with AI", listed: true };
  if (has("business", "founder", "owner", "startup", "agency")) return { name: "Running a company", listed: true };
  return { name: text, listed: false };
}

/** The slice of a YouTuber record the network needs. */
export interface NetCreator {
  id: string;
  name: string;
  category: string | null;
  source_type: string | null;
  source_detail: string | null;
  median_views: number | null;
}

export type NodeKind = "direction" | "sub" | "creator";

export interface NetNode {
  /** Position in `nodes`. */
  index: number;
  key: string;
  kind: NodeKind;
  label: string;
  direction: Direction | null;
  /** For a sub node: false when it is not on the agreed list (an old category, a tool seen in notes). */
  listed: boolean;
  /** For a creator. */
  creatorId: string | null;
  progress: Progress | null;
  views: number | null;
  /** YouTubers reached through this node. Empty for a creator. */
  members: number[];
}

export interface NetLink {
  source: number;
  target: number;
  /** A creator hanging off a source, or the frame holding the sources together. */
  kind: "frame" | "member";
}

export interface Network {
  nodes: NetNode[];
  links: NetLink[];
  /** For each node, the nodes one link away. */
  neighbours: number[][];
}

/** Drop the search keyword ("entry 2 site-builder keyword (Framer)") so it is not read as a sponsor. */
function sponsorText(detail: string | null): string {
  return (detail ?? "").replace(/entry\s*[1-4][^;]*?keyword\s*\([^)]*\)/gi, " ");
}

export function buildNetwork(creators: readonly NetCreator[], progressOf: (id: string) => Progress): Network {
  const nodes: NetNode[] = [];
  const links: NetLink[] = [];
  const byKey = new Map<string, number>();

  const add = (
    key: string,
    kind: NodeKind,
    label: string,
    direction: Direction | null,
    listed = true,
  ): number => {
    const existing = byKey.get(key);
    if (existing != null) return existing;
    const index = nodes.length;
    nodes.push({ index, key, kind, label, direction, listed, creatorId: null, progress: null, views: null, members: [] });
    byKey.set(key, index);
    return index;
  };

  const hub = {} as Record<Direction, number>;
  for (const direction of DIRECTIONS) {
    hub[direction.id] = add(`dir:${direction.id}`, "direction", direction.label, direction.id);
  }
  const sub = (direction: Direction, name: string, listed = true): number => {
    const key = `${direction}:${name}`;
    const known = byKey.get(key);
    if (known != null) return known;
    const index = add(key, "sub", name, direction, listed);
    links.push({ source: hub[direction], target: index, kind: "frame" });
    return index;
  };
  for (const name of FIELDS) sub("field", name);
  for (const name of COMPETITORS) sub("comp", name);
  for (const name of RELATED) sub("adj", name);

  for (const creator of creators) {
    const index = nodes.length;
    nodes.push({
      index,
      key: `creator:${creator.id}`,
      kind: "creator",
      label: creator.name,
      direction: null,
      listed: true,
      creatorId: creator.id,
      progress: progressOf(creator.id),
      views: creator.median_views,
      members: [],
    });
    const targets = new Set<number>();

    const field = fieldOf(creator.category);
    targets.add(sub("field", field.name, field.listed));

    const text = sponsorText(creator.source_detail);
    let competitor = false;
    let related = false;
    for (const name of COMPETITORS) {
      if (mentions(text, name)) {
        targets.add(sub("comp", name));
        competitor = true;
      }
    }
    for (const name of RELATED) {
      if (mentions(text, name)) {
        targets.add(sub("adj", name));
        related = true;
      }
    }
    for (const name of RELATED_SEEN) {
      if (mentions(text, name)) {
        targets.add(sub("adj", name, false));
        related = true;
      }
    }
    // Marked as sponsored by a competitor or a related tool, with no brand written down.
    if (creator.source_type === "comp" && !competitor && !related) targets.add(hub.comp);
    if (creator.source_type === "adj" && !related && !competitor) targets.add(hub.adj);
    if (/skool/i.test(`${creator.source_detail ?? ""} ${creator.category ?? ""}`)) targets.add(hub.skool);

    for (const target of targets) {
      links.push({ source: target, target: index, kind: "member" });
      nodes[target].members.push(index);
    }
  }

  // A direction also counts everyone under its fields or brands.
  for (const direction of DIRECTIONS) {
    const all = new Set<number>(nodes[hub[direction.id]].members);
    for (const node of nodes) {
      if (node.kind === "sub" && node.direction === direction.id) for (const member of node.members) all.add(member);
    }
    nodes[hub[direction.id]].members = [...all];
  }

  const neighbours: number[][] = nodes.map(() => []);
  for (const link of links) {
    neighbours[link.source].push(link.target);
    neighbours[link.target].push(link.source);
  }
  return { nodes, links, neighbours };
}

export type Tally = Record<Progress, number> & { found: number };

/** How the YouTubers behind one node split by progress. The six steps add up to `found`. */
export function tally(network: Network, index: number): Tally {
  const result: Tally = { found: 0, pool: 0, sent: 0, talking: 0, won: 0, live: 0, out: 0 };
  for (const member of network.nodes[index].members) {
    result.found += 1;
    const progress = network.nodes[member].progress;
    if (progress) result[progress] += 1;
  }
  return result;
}
