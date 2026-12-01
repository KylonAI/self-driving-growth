import type { CanonicalFieldValue } from "@/lib/app-definition/types";

/** Record values keyed by the App definition's field ids. */
export interface LaunchData {
  title: string;
  launch_date: string | null;
  platform: string;
  scale: string | null;
  launch_type: string | null;
  account: string | null;
  content: string | null;
  status: string | null;
  owner: string[];
  hook: string | null;
  cta: string | null;
  assets: string | null;
  post_url: string | null;
  views: number | null;
  signups: number | null;
  notes: string | null;
  /** Result fields (signup windows, landing page funnel, video, audience, adoption, revenue, cost, data notes). */
  [resultField: string]: CanonicalFieldValue;
}

export interface Launch {
  id: string;
  data: LaunchData;
  createdAt?: string;
  updatedAt?: string;
}

export interface LaunchListResult {
  launches: Launch[];
  limit: number;
  nextCursor?: string;
  hasMore: boolean;
}

export interface LaunchListControls {
  /** Inclusive YYYY-MM-DD lower bound on the post date. */
  from?: string;
  /** Inclusive YYYY-MM-DD upper bound on the post date. */
  to?: string;
  /** Only records on this platform. */
  platform?: string;
  /** Only records with no post date yet. */
  unscheduled?: boolean;
}

export type LaunchValues = Record<string, CanonicalFieldValue>;
