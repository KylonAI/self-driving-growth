"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { derive, todayIso, type Derived } from "@/lib/creators/logic";
import type {
  Creator,
  CreatorListResponse,
  CreatorPatch,
  CreatorRecordResponse,
} from "@/lib/creators/types";
import { queryKeys } from "@/lib/query-keys";

export const creatorEntityId = "creators";

function toCreator(record: CreatorRecordResponse): Creator {
  const data = record.data as Partial<Creator>;
  return {
    id: record.record_id,
    name: String(data.name ?? ""),
    channel_url: data.channel_url ?? null,
    agency: data.agency ?? null,
    category: data.category ?? null,
    source_type: data.source_type ?? null,
    source_detail: data.source_detail ?? null,
    subscribers: data.subscribers ?? null,
    median_views: data.median_views ?? null,
    views_measured_on: data.views_measured_on ?? null,
    stage: data.stage ?? "listed",
    gate: data.gate ?? null,
    quote_usd: data.quote_usd ?? null,
    agreed_usd: data.agreed_usd ?? null,
    rate_card: data.rate_card ?? null,
    round_no: data.round_no ?? 0,
    next_step: data.next_step ?? null,
    next_due: data.next_due ?? null,
    last_contacted: data.last_contacted ?? null,
    decision: data.decision ?? null,
    slot_month: data.slot_month ?? null,
    slot_step: data.slot_step ?? null,
    reopen_on: data.reopen_on ?? null,
    video_url: data.video_url ?? null,
    published_on: data.published_on ?? null,
    real_views: data.real_views ?? null,
    signups: data.signups ?? null,
    notes: data.notes ?? null,
    check_status: data.check_status ?? "unchecked",
    check_note: data.check_note ?? null,
    thread_url: data.thread_url ?? null,
    email: data.email ?? null,
    replied_on: data.replied_on ?? null,
    channel_id: data.channel_id ?? null,
    avatar_url: data.avatar_url ?? null,
    recent_videos: Array.isArray(data.recent_videos) ? data.recent_videos : [],
    videos_checked_on: data.videos_checked_on ?? null,
    reply_pending: data.reply_pending === true,
    reply_pending_on: data.reply_pending_on ?? null,
    outreach_call: data.outreach_call ?? null,
    outreach_called_on: data.outreach_called_on ?? null,
    content_note: data.content_note ?? null,
    created_at: record.created_at ?? null,
    updated_at: record.updated_at ?? null,
  };
}

async function fetchCreators(signal: AbortSignal): Promise<Creator[]> {
  const response = await fetch("/api/creators", {
    headers: { accept: "application/json" },
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  if (!response.ok) throw new Error(`Could not load the list (${response.status})`);
  const body = (await response.json()) as CreatorListResponse;
  return body.records.map(toCreator);
}

/** All creators with their derived lane, tier and next step. */
export function useCreators() {
  const query = useQuery({
    queryKey: queryKeys.creators.list(),
    queryFn: ({ signal }) => fetchCreators(signal),
    staleTime: 20_000,
  });
  const rows = useMemo<Derived[]>(() => {
    const today = todayIso();
    return (query.data ?? []).map((creator) => derive(creator, today));
  }, [query.data]);
  return { rows, isLoading: query.isLoading, isError: query.isError, error: query.error };
}

/** Ask the App to read this channel on YouTube again: avatar and the latest three long videos. */
export function useRefreshMedia() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch("/api/creators/refresh-media", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ ids: [id] }),
      });
      if (!response.ok) throw new Error(`Lookup failed (${response.status})`);
      const body = (await response.json()) as { results: Array<{ ok: boolean; error?: string }> };
      const result = body.results[0];
      if (!result?.ok) throw new Error(result?.error ?? "Lookup failed");
      return id;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.creators.all() });
    },
  });
}

export function useUpdateCreator() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: CreatorPatch }) => {
      const response = await fetch(`/api/creators/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", accept: "application/json", "x-desk-ui": "1" },
        credentials: "same-origin",
        body: JSON.stringify({ data: patch }),
      });
      if (!response.ok) {
        const detail = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(detail?.error ?? `Could not save (${response.status})`);
      }
      return toCreator((await response.json()) as CreatorRecordResponse);
    },
    onSuccess: (creator) => {
      queryClient.setQueryData<Creator[]>(queryKeys.creators.list(), (current) =>
        current ? current.map((item) => (item.id === creator.id ? creator : item)) : current,
      );
    },
  });
}
