"use client";

import { ListTree, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useKylonWorkspaceContext } from "@/components/providers/kylon-workspace-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableTitleAction } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { openKylonUrl } from "@/lib/kylon/bridge";
import { useIsKylonShell } from "@/lib/kylon/use-is-kylon-shell";
import {
  launchCreatorThreadHref,
  useCreateLaunchCreator,
  useLaunchCreators,
  useUpdateLaunchCreatorField,
} from "@/lib/launch-creators/client";
import { launchCreatorColumns } from "@/lib/launch-creators/metadata";
import type { LaunchCreator } from "@/lib/launch-creators/types";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const count = new Intl.NumberFormat("en-US");

/** Statuses that mean the creator has agreed or is further along. */
const committedStatuses = new Set(["confirmed", "briefed", "draft_review", "scheduled", "published"]);

function numberOf(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function Summary({ creators }: { creators: LaunchCreator[] }) {
  const active = creators.filter((row) => row.data.status !== "dropped");
  const committed = active.filter((row) => committedStatuses.has(String(row.data.status)));
  const committedCost = committed.reduce((sum, row) => sum + numberOf(row.data.cost_usd), 0);
  const committedViews = committed.reduce((sum, row) => sum + numberOf(row.data.expected_views), 0);
  const actualViews = active.reduce((sum, row) => sum + numberOf(row.data.views), 0);
  const items = [
    { label: "On the list", value: count.format(active.length) },
    { label: "Confirmed or later", value: count.format(committed.length) },
    { label: "Confirmed cost", value: usd.format(committedCost) },
    { label: "Confirmed expected views", value: count.format(committedViews) },
    { label: "Actual views on posted", value: count.format(actualViews) },
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-5">
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="truncate text-xs text-muted-foreground">{item.label}</dt>
          <dd className="text-lg font-semibold tabular-nums">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function AddCreator({ launchId }: { launchId: string }) {
  const create = useCreateLaunchCreator(launchId);
  const [handle, setHandle] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = handle.trim().replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, "").replace(/^@/, "");
    if (!trimmed) return;
    await create.mutateAsync({
      creator: `@${trimmed}`,
      profile_url: `https://x.com/${trimmed}`,
    });
    setHandle("");
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="flex items-center gap-2">
      <Input
        aria-label="Creator X account"
        placeholder="@handle or X profile link"
        value={handle}
        onChange={(event) => setHandle(event.target.value)}
        className="h-8 w-56"
      />
      <Button type="submit" size="sm" variant="secondary" disabled={create.isPending || !handle.trim()}>
        <Plus className="icon-14" />
        Add creator
      </Button>
      {create.isError ? (
        <span role="alert" className="text-body-sm text-destructive">
          {create.error.message}
        </span>
      ) : null}
    </form>
  );
}

export function LaunchCreators({ launchId, isolated = false }: { launchId: string; isolated?: boolean }) {
  const creatorsQuery = useLaunchCreators(launchId);
  const updateField = useUpdateLaunchCreatorField(launchId);
  const inKylon = useIsKylonShell();
  const kylonWorkspace = useKylonWorkspaceContext();

  const discussAction: DataTableTitleAction<LaunchCreator> | undefined =
    inKylon && kylonWorkspace
      ? {
          key: "discuss",
          icon: <ListTree className="icon-14" />,
          label: "Discuss",
          tooltip: "Discuss this creator in a thread",
          onClick: (row) => {
            openKylonUrl(launchCreatorThreadHref(kylonWorkspace, row.id));
          },
        }
      : undefined;

  return (
    <section aria-labelledby="launch-creators-heading" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="launch-creators-heading" className="text-lg font-semibold tracking-tight">
            Creators
          </h2>
          <p className="text-body-sm text-muted-foreground">
            Each creator in this launch: status, what they post, price, numbers and payment status. Payee details stay outside this App.
          </p>
        </div>
        {!isolated ? <AddCreator launchId={launchId} /> : null}
      </div>

      {creatorsQuery.isError ? (
        <Alert variant="danger">
          <AlertTitle>The creator list did not load</AlertTitle>
          <AlertDescription>{creatorsQuery.error.message}</AlertDescription>
        </Alert>
      ) : (
        <>
          {creatorsQuery.data ? <Summary creators={creatorsQuery.data} /> : null}
          <div className="h-[560px] min-h-0">
            <DataTable<LaunchCreator>
              columns={launchCreatorColumns}
              rows={creatorsQuery.data ?? []}
              loading={creatorsQuery.isPending}
              titleColumnKey="creator"
              getRowId={(row) => row.id}
              getRowTitle={(row) => row.data.creator}
              editable={!isolated}
              titleEditsOnClick={!discussAction}
              titleAction={discussAction}
              onCellCommit={(row, column, value) =>
                updateField.mutateAsync({ creatorId: row.id, fieldKey: column.key, value })
              }
              columnWidthStorageKey="launch-creators"
              emptyTitle="No creators in this launch yet"
              emptyDescription="Add one with an X account at the top right."
            />
          </div>
          {updateField.isError ? (
            <p role="alert" className="text-body-sm text-destructive">
              {updateField.error.message}
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
