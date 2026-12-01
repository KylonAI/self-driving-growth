import type { CanonicalFieldValue } from "@/lib/app-definition/types";

/** Record values keyed by the App definition's launch_creators field keys. */
export type LaunchCreatorValues = Record<string, CanonicalFieldValue> & {
  creator: string;
  launch_id: string;
};

export interface LaunchCreator {
  id: string;
  data: LaunchCreatorValues;
  createdAt?: string;
  updatedAt?: string;
}

export interface LaunchCreatorListResult {
  creators: LaunchCreator[];
  limit: number;
  nextCursor?: string;
  hasMore: boolean;
}
