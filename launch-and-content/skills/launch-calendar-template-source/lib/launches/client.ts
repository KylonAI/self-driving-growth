"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { DataValue } from "@/components/ui/data-types";
import type { AppRecordListResponse, AppRecordResponse } from "@/lib/app-definition/types";
import { appRecordThreadHref, type KylonWorkspaceContext } from "@/lib/kylon/bridge";
import { launchEntityId, launchResultFields } from "@/lib/launches/metadata";
import type { Launch, LaunchData, LaunchListControls, LaunchValues } from "@/lib/launches/types";
import { queryKeys } from "@/lib/query-keys";

async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Request failed with status ${response.status}`);
  }
  return (await response.json()) as T;
}

function asText(value: unknown) {
  return typeof value === "string" && value !== "" ? value : null;
}

function asNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function resultValue(type: string, value: unknown) {
  if (type === "number" || type === "currency" || type === "percent") return asNumber(value);
  if (type === "checkbox") return typeof value === "boolean" ? value : null;
  return asText(value);
}

function toLaunch(record: AppRecordResponse): Launch {
  const data = record.data;
  const results = Object.fromEntries(
    launchResultFields.map((field) => [field.key, resultValue(field.type, data[field.key])]),
  );
  return {
    id: record.record_id,
    data: {
      ...results,
      title: String(data.title ?? ""),
      launch_date: asText(data.launch_date),
      platform: asText(data.platform) ?? "x",
      scale: asText(data.scale),
      launch_type: asText(data.launch_type),
      account: asText(data.account),
      content: asText(data.content),
      status: asText(data.status),
      owner: Array.isArray(data.owner)
        ? data.owner.filter((item): item is string => typeof item === "string")
        : [],
      hook: asText(data.hook),
      cta: asText(data.cta),
      assets: asText(data.assets),
      post_url: asText(data.post_url),
      views: asNumber(data.views),
      signups: asNumber(data.signups),
      notes: asText(data.notes),
    },
    createdAt: record.created_at,
    updatedAt: record.updated_at,
  };
}

export function launchValues(launch: Launch): LaunchValues {
  return { ...launch.data };
}

/** Loads every post in a date window (the calendar grid), paging through the API. */
export function useLaunches(controls: LaunchListControls) {
  const params = {
    from: controls.from ?? null,
    to: controls.to ?? null,
    unscheduled: controls.unscheduled ?? null,
  };
  return useQuery({
    queryKey: queryKeys.launches.list(params),
    staleTime: 15_000,
    placeholderData: (previous) => previous,
    queryFn: async () => {
      const launches: Launch[] = [];
      let cursor: string | undefined;
      do {
        const search = new URLSearchParams({ limit: "500" });
        if (controls.from) search.set("from", controls.from);
        if (controls.to) search.set("to", controls.to);
        if (controls.unscheduled) search.set("unscheduled", "true");
        if (cursor) search.set("cursor", cursor);
        const page = await readJson<AppRecordListResponse>(
          await fetch(`/api/launches?${search}`, { headers: { accept: "application/json" } }),
        );
        launches.push(...page.records.map(toLaunch));
        cursor = page.pagination.has_more ? page.pagination.next_cursor : undefined;
      } while (cursor);
      return launches;
    },
  });
}

export function useLaunch(launchId: string) {
  return useQuery({
    queryKey: queryKeys.launches.detail(launchId),
    staleTime: 15_000,
    queryFn: async () =>
      toLaunch(
        await readJson<AppRecordResponse>(
          await fetch(`/api/launches/${encodeURIComponent(launchId)}`, {
            headers: { accept: "application/json" },
          }),
        ),
      ),
  });
}

export function useCreateLaunch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: Partial<LaunchData> & { title: string }) =>
      toLaunch(
        await readJson<AppRecordResponse>(
          await fetch("/api/launches", {
            method: "POST",
            headers: { "content-type": "application/json", accept: "application/json" },
            body: JSON.stringify({ data }),
          }),
        ),
      ),
    onSuccess: (launch) => {
      queryClient.setQueryData(queryKeys.launches.detail(launch.id), launch);
      void queryClient.invalidateQueries({ queryKey: queryKeys.launches.lists() });
    },
  });
}

export function useUpdateLaunchField() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      launchId,
      fieldKey,
      value,
    }: {
      launchId: string;
      fieldKey: string;
      value: DataValue;
    }) =>
      toLaunch(
        await readJson<AppRecordResponse>(
          await fetch(`/api/launches/${encodeURIComponent(launchId)}`, {
            method: "PATCH",
            headers: { "content-type": "application/json", accept: "application/json" },
            body: JSON.stringify({ data: { [fieldKey]: value ?? null } }),
          }),
        ),
      ),
    onSuccess: (launch) => {
      queryClient.setQueryData(queryKeys.launches.detail(launch.id), launch);
      void queryClient.invalidateQueries({ queryKey: queryKeys.launches.lists() });
    },
  });
}

export function useDeleteLaunch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (launchId: string) => {
      await readJson(
        await fetch(`/api/launches/${encodeURIComponent(launchId)}`, { method: "DELETE" }),
      );
      return launchId;
    },
    onSuccess: (launchId) => {
      queryClient.removeQueries({ queryKey: queryKeys.launches.detail(launchId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.launches.lists() });
    },
  });
}

export function launchThreadHref(context: KylonWorkspaceContext, launchId: string) {
  return appRecordThreadHref(context, launchEntityId, launchId);
}
