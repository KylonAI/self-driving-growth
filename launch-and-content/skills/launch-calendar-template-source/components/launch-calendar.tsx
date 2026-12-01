"use client";

import { Check, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { Route } from "next";
import { useMemo } from "react";
import { NewLaunchDialog } from "@/components/new-launch-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { buildCalendarDays, formatDateKey } from "@/components/ui/calendar-utils";
import { OPTION_COLORS } from "@/components/ui/field-values/shared";
import { Skeleton } from "@/components/ui/skeleton";
import { useLaunches } from "@/lib/launches/client";
import {
  accountIds,
  accountOptions,
  directionOptions,
  optionLabel,
  platformIds,
  platformOptions,
  scaleOptions,
} from "@/lib/launches/metadata";
import type { Launch } from "@/lib/launches/types";
import { buildUrlStateHref, readUrlState } from "@/lib/url-state";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const accountFilters = ["all", ...accountIds] as const;
const platformFilters = ["all", ...platformIds] as const;
const monthPattern = /^(\d{4})-(0[1-9]|1[0-2])$/;
const newDatePattern = /^\d{4}-\d{2}-\d{2}$/;

function currentMonthKey() {
  return formatDateKey(new Date()).slice(0, 7);
}

function parseMonth(value: string | null) {
  const match = value ? monthPattern.exec(value) : null;
  const key = match ? value! : currentMonthKey();
  const [year, month] = key.split("-").map(Number) as [number, number];
  return { key, year, monthIndex: month - 1 };
}

function shiftMonth(year: number, monthIndex: number, delta: number) {
  const date = new Date(year, monthIndex + delta, 1);
  return formatDateKey(date).slice(0, 7);
}

/** A post counts toward the cadence when it has a launch size and was not dropped. */
function countsAs(launch: Launch, scale: "big" | "small" | "any") {
  if (launch.data.status === "dropped" || !launch.data.scale) return false;
  return scale === "any" || launch.data.scale === scale;
}

function directionColor(directionId: string | null) {
  const color = directionOptions.find((option) => option.id === directionId)?.color;
  return (color && OPTION_COLORS[color]?.text) || "text-tertiary-foreground";
}

export function LaunchCalendar() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const month = parseMonth(searchParams.get("month"));
  const account = readUrlState(searchParams, "account", accountFilters, "all");
  const platform = readUrlState(searchParams, "platform", platformFilters, "all");
  const rawNew = searchParams.get("new");
  const newDate = rawNew && newDatePattern.test(rawNew) ? rawNew : null;
  const newOpen = rawNew === "undated" || newDate != null;

  const days = useMemo(() => buildCalendarDays(month.year, month.monthIndex), [month.year, month.monthIndex]);
  const range = { from: days[0]!.key, to: days[days.length - 1]!.key };
  const scheduled = useLaunches(range);
  const unscheduled = useLaunches({ unscheduled: true });

  const href = (patch: Record<string, string | null>) =>
    buildUrlStateHref({ pathname, search: searchParams }, patch) as Route;

  const visible = (launch: Launch) =>
    (account === "all" || launch.data.account === account) &&
    (platform === "all" || launch.data.platform === platform);

  const byDate = useMemo(() => {
    const map = new Map<string, Launch[]>();
    for (const launch of scheduled.data ?? []) {
      if (!launch.data.launch_date || !visible(launch)) continue;
      const list = map.get(launch.data.launch_date);
      if (list) list.push(launch);
      else map.set(launch.data.launch_date, [launch]);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scheduled.data, account, platform]);

  const ideas = (unscheduled.data ?? []).filter(visible);
  const todayKey = formatDateKey(new Date());
  const weeks = useMemo(() => {
    const rows: (typeof days)[] = [];
    for (let index = 0; index < days.length; index += 7) rows.push(days.slice(index, index + 7));
    return rows;
  }, [days]);
  // Cadence is checked across all platforms and accounts, whatever the filter shows.
  const allScheduled = scheduled.data ?? [];
  const monthKey = month.key;
  const bigLaunch = allScheduled.find(
    (launch) => countsAs(launch, "big") && launch.data.launch_date?.slice(0, 7) === monthKey,
  );

  const monthLabel = new Date(month.year, month.monthIndex).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  const detailHref = (launch: Launch) =>
    buildUrlStateHref(
      { pathname: `/launches/${encodeURIComponent(launch.id)}` },
      { month: searchParams.get("month") },
    ) as Route;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-3 px-4 pt-5 pb-4 lg:px-6">
        <div className="flex items-center gap-1">
          <Button asChild size="icon-sm" variant="ghost" aria-label="Previous month">
            <Link href={href({ month: shiftMonth(month.year, month.monthIndex, -1) })} replace>
              <ChevronLeft className="icon-16" />
            </Link>
          </Button>
          <Button asChild size="sm" variant="ghost" className="px-2 text-xs">
            <Link href={href({ month: null })} replace>
              Today
            </Link>
          </Button>
          <Button asChild size="icon-sm" variant="ghost" aria-label="Next month">
            <Link href={href({ month: shiftMonth(month.year, month.monthIndex, 1) })} replace>
              <ChevronRight className="icon-16" />
            </Link>
          </Button>
        </div>
        <h1 className="min-w-44 text-xl font-semibold tracking-tight">{monthLabel}</h1>
        {scheduled.isPending ? null : bigLaunch ? (
          <Link
            href={detailHref(bigLaunch)}
            className="max-w-72 truncate text-xs text-muted-foreground hover:text-foreground"
          >
            Big launch: <span className="font-medium text-foreground">{bigLaunch.data.title}</span>
            {bigLaunch.data.status === "idea" ? " (tentative)" : null}
          </Link>
        ) : null}

        <nav aria-label="Platform" className="flex flex-wrap items-center gap-1">
          {platformFilters.map((id) => (
            <Link
              key={id}
              href={href({ platform: id === "all" ? null : id })}
              replace
              aria-current={platform === id ? "true" : undefined}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs transition-colors",
                platform === id
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              {id === "all" ? "All platforms" : optionLabel(platformOptions, id)}
            </Link>
          ))}
        </nav>

        <nav aria-label="Posting account" className="flex flex-wrap items-center gap-1">
          {accountFilters.map((id) => (
            <Link
              key={id}
              href={href({ account: id === "all" ? null : id })}
              replace
              aria-current={account === id ? "true" : undefined}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs transition-colors",
                account === id
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              {id === "all" ? "All accounts" : optionLabel(accountOptions, id)}
            </Link>
          ))}
        </nav>

        <div aria-label="Legend" className="ml-auto flex items-center gap-3 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-3 w-5 rounded-sm border border-border" />
            Confirmed
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-3 w-5 rounded-sm border border-dashed border-foreground/40" />
            Tentative
          </span>
        </div>
        <Button asChild size="sm">
          <Link href={href({ new: todayKey })} scroll={false}>
            <Plus className="icon-14" />
            New post
          </Link>
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-4 pb-6 lg:flex-row lg:px-6">
        <section aria-label={`${monthLabel} posts`} className="min-w-0 flex-1">
          {scheduled.isError ? (
            <Alert variant="danger">
              <AlertTitle>Could not load the calendar</AlertTitle>
              <AlertDescription>{scheduled.error.message}</AlertDescription>
            </Alert>
          ) : (
            <div className="grid grid-cols-7 overflow-hidden rounded-lg border border-border">
              {WEEKDAYS.map((day) => (
                <div
                  key={day}
                  className="border-r border-border/70 bg-muted px-2 py-1.5 text-xs font-medium text-muted-foreground last:border-r-0"
                >
                  {day}
                </div>
              ))}
              {weeks.map((week) =>
                week.map((day) => {
                    const launches = byDate.get(day.key) ?? [];
                    const isToday = day.key === todayKey;
                    return (
                      <div
                        key={day.key}
                        data-date={day.key}
                        className={cn(
                          "group/day relative flex min-h-28 min-w-0 flex-col gap-1 border-t border-r border-border/70 p-1.5 [&:nth-child(7n)]:border-r-0",
                          !day.isCurrentMonth && "bg-muted/40",
                        )}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className={cn(
                              "inline-flex size-6 items-center justify-center rounded-full text-xs tabular-nums",
                              isToday && "bg-primary font-semibold text-primary-foreground",
                              !day.isCurrentMonth && !isToday && "text-muted-foreground/60",
                            )}
                          >
                            {day.date}
                          </span>
                          <Link
                            href={href({ new: day.key })}
                            scroll={false}
                            aria-label={`New post on ${day.key}`}
                            className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/day:opacity-100"
                          >
                            <Plus className="icon-14" />
                          </Link>
                        </div>
                        {scheduled.isPending ? (
                          day.isCurrentMonth && day.date % 5 === 0 ? (
                            <Skeleton className="h-9 rounded" />
                          ) : null
                        ) : (
                          launches.map((launch) => (
                            <LaunchChip key={launch.id} launch={launch} href={detailHref(launch)} />
                          ))
                        )}
                      </div>
                    );
                  }),
              )}
            </div>
          )}
        </section>

        <aside aria-label="Posts without a date" className="w-full shrink-0 lg:w-64">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-label-md">No date yet</h2>
            <Button asChild size="xs" variant="ghost">
              <Link href={href({ new: "undated" })} scroll={false}>
                <Plus className="icon-14" />
                Idea
              </Link>
            </Button>
          </div>
          {unscheduled.isPending ? (
            <div className="space-y-2">
              <Skeleton className="h-12 rounded-md" />
              <Skeleton className="h-12 rounded-md" />
            </div>
          ) : ideas.length === 0 ? (
            <p className="text-body-sm text-muted-foreground">
              Ideas without a post date land here until they are scheduled.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {ideas.map((launch) => (
                <li key={launch.id}>
                  <LaunchChip launch={launch} href={detailHref(launch)} roomy />
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>

      <NewLaunchDialog
        open={newOpen}
        defaultDate={newDate}
        defaultAccount={account === "all" ? null : account}
        defaultPlatform={platform === "all" ? null : platform}
        onOpenChange={(open) => {
          if (!open) router.replace(href({ new: null }), { scroll: false });
        }}
      />
    </div>
  );
}

function LaunchChip({ launch, href, roomy = false }: { launch: Launch; href: Route; roomy?: boolean }) {
  const { data } = launch;
  // A launch opens its own page: details plus that launch's creator tracking.
  // The discussion thread is one click away from that page.
  const platformLabel = optionLabel(platformOptions, data.platform) ?? "X";
  const accountLabel = optionLabel(accountOptions, data.account) ?? "No account";
  const directionLabel = optionLabel(directionOptions, data.launch_type);
  const scaleLabel = data.scale === "big" ? "Big" : data.scale === "small" ? "Small" : null;
  const dropped = data.status === "dropped";
  // Tentative ("Idea") posts are drawn dashed; anything further along is confirmed and solid.
  const tentative = data.status === "idea";
  const posted = data.status === "posted";

  return (
    <Link
      href={href}
      title={[data.title, optionLabel(scaleOptions, data.scale), platformLabel, accountLabel, directionLabel]
        .filter(Boolean)
        .join(" · ")}
      className={cn(
        "block min-w-0 rounded-md border border-border/70 bg-background px-1.5 py-1 transition-colors hover:border-foreground/30",
        roomy && "px-2.5 py-2",
        data.scale === "big" && "border-foreground/50",
        tentative && "border-dashed bg-transparent",
        dropped && "opacity-50",
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <span
          aria-hidden
          className={cn("size-1.5 shrink-0 rounded-full bg-current", directionColor(data.launch_type))}
        />
        <span className={cn("truncate text-xs font-medium leading-4", dropped && "line-through")}>
          {data.title}
        </span>
        {posted ? <Check aria-label="Posted" className="icon-12 shrink-0 text-success" /> : null}
      </span>
      <span className="mt-0.5 block truncate pl-3 text-[11px] leading-4 text-muted-foreground">
        {scaleLabel ? <span className="font-medium text-foreground">{scaleLabel} · </span> : null}
        {[platformLabel, accountLabel, directionLabel].filter(Boolean).join(" · ")}
      </span>
    </Link>
  );
}
