"use client";

import { ChevronLeft, ListTree, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { Route } from "next";
import { useEffect, useState } from "react";
import { useKylonWorkspaceContext } from "@/components/providers/kylon-workspace-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { FieldListItemFrame } from "@/components/ui/field-list";
import { FieldValuePopover } from "@/components/ui/field-value-popover";
import { LaunchClicksSection } from "@/components/launch-clicks";
import { LaunchCreators } from "@/components/launch-creators";
import { Skeleton } from "@/components/ui/skeleton";
import { openKylonUrl } from "@/lib/kylon/bridge";
import {
  launchThreadHref,
  launchValues,
  useDeleteLaunch,
  useLaunch,
  useUpdateLaunchField,
} from "@/lib/launches/client";
import { launchDetailFields, launchResultSectionFields } from "@/lib/launches/metadata";
import { cn } from "@/lib/utils";

/** Free-text fields that read better across the full width. */
const wideFields = new Set(["content", "hook", "cta", "assets", "notes", "window_overlap", "data_note"]);
import { buildUrlStateHref } from "@/lib/url-state";

function TitleEditor({ value, onCommit }: { value: string; onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);

  const commit = () => {
    const next = draft.trim();
    if (next && next !== value) onCommit(next);
    else setDraft(value);
  };

  return (
    <input
      aria-label="Post title"
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setDraft(value);
          event.currentTarget.blur();
        }
      }}
      className="w-full min-w-0 rounded-md bg-transparent px-1 py-0.5 -mx-1 text-2xl font-semibold tracking-tight outline-none hover:bg-accent/60 focus:bg-accent/60"
    />
  );
}

export function LaunchDetail({ launchId, isolated = false }: { launchId: string; isolated?: boolean }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const kylonWorkspace = useKylonWorkspaceContext();
  const launchQuery = useLaunch(launchId);
  const updateField = useUpdateLaunchField();
  const deleteLaunch = useDeleteLaunch();

  const calendarHref = buildUrlStateHref(
    { pathname: "/" },
    { month: searchParams.get("month") ?? launchQuery.data?.data.launch_date?.slice(0, 7) ?? null },
  ) as Route;

  if (launchQuery.isPending) {
    return <Skeleton aria-label="Loading post" className="h-96 w-full rounded-lg" />;
  }
  if (launchQuery.isError) {
    return (
      <div className="space-y-3">
        <Alert variant="danger">
          <AlertTitle>This post could not be opened</AlertTitle>
          <AlertDescription>{launchQuery.error.message}</AlertDescription>
        </Alert>
        {!isolated ? (
          <Button asChild size="sm" variant="ghost">
            <Link href={calendarHref}>
              <ChevronLeft className="icon-14" />
              Back to calendar
            </Link>
          </Button>
        ) : null}
      </div>
    );
  }

  const launch = launchQuery.data;
  // ?view=creators shows only this launch's creator tracking (used by the isolated presentation route).
  const creatorsOnly = searchParams.get("view") === "creators";
  const threadHref = kylonWorkspace ? launchThreadHref(kylonWorkspace, launch.id) : null;
  const commit = (fieldKey: string, value: Parameters<typeof updateField.mutateAsync>[0]["value"]) =>
    updateField.mutateAsync({ launchId: launch.id, fieldKey, value });

  if (creatorsOnly) {
    return (
      <div className="mx-auto w-full max-w-7xl space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">{launch.data.title}</h1>
        <LaunchCreators launchId={launch.id} isolated={isolated} />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl">
    <article className="mx-auto w-full max-w-4xl">
      {!isolated ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <Button asChild size="sm" variant="ghost" className="-ml-2">
            <Link href={calendarHref}>
              <ChevronLeft className="icon-14" />
              Calendar
            </Link>
          </Button>
          <div className="flex items-center gap-2">
            {threadHref ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  if (!openKylonUrl(threadHref)) window.location.assign(threadHref);
                }}
              >
                <ListTree className="icon-14" />
                Discuss in thread
              </Button>
            ) : null}
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button type="button" size="sm" variant="ghost" aria-label="Delete post">
                  <Trash2 className="icon-14" />
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete this post?</AlertDialogTitle>
                  <AlertDialogDescription>
                    &ldquo;{launch.data.title}&rdquo; will be removed from the calendar. This cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    variant="destructive"
                    onClick={async () => {
                      await deleteLaunch.mutateAsync(launch.id);
                      router.replace(calendarHref);
                    }}
                  >
                    Delete
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
      ) : null}

      <header className="border-b border-border pb-4">
        {isolated ? (
          <h1 className="text-2xl font-semibold tracking-tight">{launch.data.title}</h1>
        ) : (
          <TitleEditor value={launch.data.title} onCommit={(value) => void commit("title", value)} />
        )}
      </header>

      <div className="grid grid-cols-1 gap-x-6 gap-y-5 pt-5 sm:grid-cols-2 lg:grid-cols-3">
        {launchDetailFields.map((field) => {
          const values = launchValues(launch);
          return (
            <FieldListItemFrame
              key={field.key}
              label={field.label}
              className={cn(wideFields.has(field.key) && "sm:col-span-2 lg:col-span-3")}
            >
              <FieldValuePopover
                value={values[field.key as keyof typeof values]}
                field={isolated ? { ...field, editable: false } : field}
                onCommit={isolated ? undefined : (value) => void commit(field.key, value)}
                variant="field-list"
              />
            </FieldListItemFrame>
          );
        })}
      </div>

      {launchResultSectionFields.map((section) => {
        const values = launchValues(launch);
        return (
          <section key={section.title} className="mt-8 border-t border-border pt-5">
            <h2 className="text-body-sm font-semibold uppercase tracking-wide text-muted-foreground">{section.title}</h2>
            <div className="grid grid-cols-1 gap-x-6 gap-y-5 pt-4 sm:grid-cols-2 lg:grid-cols-4">
              {section.fields.map((field) => (
                <FieldListItemFrame
                  key={field.key}
                  label={field.label}
                  className={cn(wideFields.has(field.key) && "sm:col-span-2 lg:col-span-4")}
                >
                  <FieldValuePopover
                    value={values[field.key]}
                    field={isolated ? { ...field, editable: false } : field}
                    onCommit={isolated ? undefined : (value) => void commit(field.key, value)}
                    variant="field-list"
                  />
                </FieldListItemFrame>
              ))}
            </div>
          </section>
        );
      })}

      {updateField.isError ? (
        <p role="alert" className="mt-4 text-body-sm text-destructive">
          {updateField.error.message}
        </p>
      ) : null}
    </article>
    <div className="mx-auto mt-10 w-full max-w-4xl border-t border-border pt-6">
      <LaunchClicksSection launchId={launch.id} postUrl={launch.data.post_url} />
    </div>
    <div className="mt-10 border-t border-border pt-6">
      <LaunchCreators launchId={launch.id} isolated={isolated} />
    </div>
    </div>
  );
}
