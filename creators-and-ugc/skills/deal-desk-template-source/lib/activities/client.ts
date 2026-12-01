"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import type {
  Activity,
  ActivityKind,
  ActivityListResponse,
  ActivityRecordResponse,
} from "@/lib/activities/types";
import { queryKeys } from "@/lib/query-keys";

function toActivity(record: ActivityRecordResponse): Activity {
  const data = record.data as Partial<Activity>;
  return {
    id: record.record_id,
    creator_id: String(data.creator_id ?? ""),
    kind: (data.kind ?? "note") as ActivityKind,
    happened_on: String(data.happened_on ?? ""),
    summary: data.summary ?? null,
    amount_usd: data.amount_usd ?? null,
    author: data.author ?? null,
    created_at: record.created_at ?? null,
  };
}

async function fetchActivities(signal: AbortSignal): Promise<Activity[]> {
  const response = await fetch("/api/activities", {
    headers: { accept: "application/json" },
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  if (!response.ok) throw new Error(`Could not load follow-ups (${response.status})`);
  const body = (await response.json()) as ActivityListResponse;
  return body.records.map(toActivity);
}

/** Every follow-up entry, newest first, plus a lookup of each YouTuber's entries. */
export function useActivities() {
  const query = useQuery({
    queryKey: queryKeys.activities.list(),
    queryFn: ({ signal }) => fetchActivities(signal),
    staleTime: 20_000,
  });
  const byCreator = useMemo(() => {
    const map = new Map<string, Activity[]>();
    for (const activity of query.data ?? []) {
      const list = map.get(activity.creator_id);
      if (list) list.push(activity);
      else map.set(activity.creator_id, [activity]);
    }
    return map;
  }, [query.data]);
  return { byCreator, isLoading: query.isLoading, isError: query.isError };
}

export interface NewActivity {
  creator_id: string;
  kind: ActivityKind;
  happened_on: string;
  summary: string | null;
  amount_usd: number | null;
}

export function useAddActivity() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: NewActivity) => {
      const response = await fetch("/api/activities", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json", "x-desk-ui": "1" },
        credentials: "same-origin",
        body: JSON.stringify({ data: input }),
      });
      if (!response.ok) {
        const detail = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(detail?.error ?? `Could not save (${response.status})`);
      }
      return toActivity((await response.json()) as ActivityRecordResponse);
    },
    onSuccess: () => {
      // Recording an entry also moves the YouTuber, so both lists are stale.
      void queryClient.invalidateQueries({ queryKey: queryKeys.activities.all() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.creators.all() });
    },
  });
}

export function useDeleteActivity() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(`/api/activities/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { accept: "application/json" },
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error(`Could not delete (${response.status})`);
      return id;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.activities.all() });
    },
  });
}
