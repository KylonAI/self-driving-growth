"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { DataValue } from "@/components/ui/data-types";
import type { AppRecordListResponse, AppRecordResponse } from "@/lib/app-definition/types";
import { appRecordThreadHref, type KylonWorkspaceContext } from "@/lib/kylon/bridge";
import { launchCreatorEntityId } from "@/lib/launch-creators/metadata";
import type { LaunchCreator, LaunchCreatorValues } from "@/lib/launch-creators/types";
import { queryKeys } from "@/lib/query-keys";

async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Request failed with status ${response.status}`);
  }
  return (await response.json()) as T;
}

function toCreator(record: AppRecordResponse): LaunchCreator {
  return {
    id: record.record_id,
    data: {
      ...record.data,
      creator: String(record.data.creator ?? ""),
      launch_id: String(record.data.launch_id ?? ""),
    } as LaunchCreatorValues,
    createdAt: record.created_at,
    updatedAt: record.updated_at,
  };
}

/** Every creator in one launch. Launch rosters are small (tens), so this pages through to the end. */
export function useLaunchCreators(launchId: string) {
  return useQuery({
    queryKey: queryKeys.launchCreators.list(launchId),
    staleTime: 15_000,
    queryFn: async () => {
      const creators: LaunchCreator[] = [];
      let cursor: string | undefined;
      do {
        const search = new URLSearchParams({ launch_id: launchId, limit: "500" });
        if (cursor) search.set("cursor", cursor);
        const page = await readJson<AppRecordListResponse>(
          await fetch(`/api/launch-creators?${search}`, { headers: { accept: "application/json" } }),
        );
        creators.push(...page.records.map(toCreator));
        cursor = page.pagination.has_more ? page.pagination.next_cursor : undefined;
      } while (cursor);
      return creators;
    },
  });
}

export function useCreateLaunchCreator(launchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: Partial<LaunchCreatorValues> & { creator: string }) =>
      toCreator(
        await readJson<AppRecordResponse>(
          await fetch("/api/launch-creators", {
            method: "POST",
            headers: { "content-type": "application/json", accept: "application/json" },
            body: JSON.stringify({ data: { ...data, launch_id: launchId } }),
          }),
        ),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.launchCreators.list(launchId) });
    },
  });
}

export function useUpdateLaunchCreatorField(launchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      creatorId,
      fieldKey,
      value,
    }: {
      creatorId: string;
      fieldKey: string;
      value: DataValue;
    }) =>
      toCreator(
        await readJson<AppRecordResponse>(
          await fetch(`/api/launch-creators/${encodeURIComponent(creatorId)}`, {
            method: "PATCH",
            headers: { "content-type": "application/json", accept: "application/json" },
            body: JSON.stringify({ data: { [fieldKey]: value ?? null } }),
          }),
        ),
      ),
    onSuccess: (updated) => {
      queryClient.setQueryData<LaunchCreator[]>(queryKeys.launchCreators.list(launchId), (rows) =>
        rows?.map((row) => (row.id === updated.id ? updated : row)),
      );
    },
  });
}

export function useDeleteLaunchCreator(launchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (creatorId: string) => {
      await readJson(
        await fetch(`/api/launch-creators/${encodeURIComponent(creatorId)}`, { method: "DELETE" }),
      );
      return creatorId;
    },
    onSuccess: (creatorId) => {
      queryClient.setQueryData<LaunchCreator[]>(queryKeys.launchCreators.list(launchId), (rows) =>
        rows?.filter((row) => row.id !== creatorId),
      );
    },
  });
}

export function launchCreatorThreadHref(context: KylonWorkspaceContext, creatorId: string) {
  return appRecordThreadHref(context, launchCreatorEntityId, creatorId);
}
