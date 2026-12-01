"use client";

import Link from "next/link";
import type { Route } from "next";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import {
  CategoryText,
  DueText,
  GateText,
  LastEmail,
  LoadState,
  NextCell,
  PageHead,
  RowLink,
  Ruler,
  SourceChip,
  ThreadButton,
  ViewsCell,
  WhoCell,
} from "@/components/desk/parts";
import { useActivities } from "@/lib/activities/client";
import { ACTIVITY_LABEL, type Activity } from "@/lib/activities/types";
import { useCreators } from "@/lib/creators/client";
import { CATEGORIES, CHECK_LABEL, SOURCE_LABEL, shortDate, type Derived } from "@/lib/creators/logic";
import type { CheckStatus, CreatorSource } from "@/lib/creators/types";
import { buildUrlStateHref } from "@/lib/url-state";

export type StageColumns = "pool" | "outreach" | "deals";

export interface StageGroup {
  key: string;
  label: string;
}

interface StagePageProps {
  title: string;
  columns: StageColumns;
  groups: StageGroup[];
  /** Which group a creator belongs to on this page, or null when it is not on this page. */
  groupOf: (row: Derived) => string | null;
  note?: ReactNode;
}

const SOURCES: CreatorSource[] = ["comp", "adj", "owner", "agency", "list", "cover", "none"];
const NO_CATEGORY = "none";
const CHECKS: CheckStatus[] = ["full_pass", "basic_pass", "failed", "unchecked"];

const HEADS: Record<StageColumns, { cls: string; labels: string[]; numeric: number[] }> = {
  pool: { cls: "gpool", labels: ["Channel", "Category", "Median views", "Source", "Entry check", "Next step"], numeric: [2] },
  outreach: {
    cls: "gout",
    labels: ["Channel", "Category", "Median views", "Source", "Last contacted", "Next step", "Date"],
    numeric: [2, 6],
  },
  deals: {
    cls: "poolrow",
    labels: ["Channel", "Category", "Median views", "Latest entry", "Quote vs target", "Next step", "Last email", ""],
    numeric: [2, 6],
  },
};

function LastActivity({ activity }: { activity: Activity | undefined }) {
  if (!activity) return <span className="last" />;
  return (
    <span className="last" title={activity.summary ?? undefined}>
      <b>
        {shortDate(activity.happened_on)} {ACTIVITY_LABEL[activity.kind]}
      </b>
      {activity.summary ? <span>{activity.summary}</span> : null}
    </span>
  );
}

function Cells({ row, columns, entries }: { row: Derived; columns: StageColumns; entries: Activity[] }) {
  const last = entries[0];
  const shared = (
    <>
      <WhoCell row={row} />
      <CategoryText row={row} />
      <ViewsCell row={row} />
      {columns === "deals" ? (
        <LastActivity activity={last} />
      ) : (
        <span>
          <SourceChip row={row} />
        </span>
      )}
    </>
  );
  if (columns === "pool") {
    return (
      <>
        {shared}
        <GateText row={row} />
        <NextCell row={row} />
      </>
    );
  }
  if (columns === "outreach") {
    const last = row.creator.last_contacted;
    return (
      <>
        {shared}
        <span className={last ? "cat" : "cat na"}>{last || "None logged"}</span>
        <NextCell row={row} />
        <DueText row={row} />
      </>
    );
  }
  return (
    <>
      {shared}
      <Ruler row={row} />
      <NextCell row={row} />
      <LastEmail row={row} activities={entries} />
      <ThreadButton row={row} />
    </>
  );
}

const byViews = (a: Derived, b: Derived) => (b.creator.median_views ?? 0) - (a.creator.median_views ?? 0);

export function StagePage({ title, columns, groups, groupOf, note }: StagePageProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { rows, isLoading, isError, error } = useCreators();
  const { byCreator } = useActivities();

  const groupKeys = groups.map((group) => group.key);
  const stageParam = searchParams.get("stage");
  const current = stageParam && groupKeys.includes(stageParam) ? stageParam : "all";
  const catParam = searchParams.get("cat");
  const category =
    catParam && (catParam === NO_CATEGORY || (CATEGORIES as readonly string[]).includes(catParam)) ? catParam : "all";
  const srcParam = searchParams.get("src");
  const source = srcParam && (SOURCES as string[]).includes(srcParam) ? srcParam : "all";
  const chkParam = searchParams.get("chk");
  const check = chkParam && (CHECKS as string[]).includes(chkParam) ? chkParam : "all";

  const href = (patch: Record<string, string | null>) =>
    buildUrlStateHref({ pathname, search: searchParams.toString() }, patch) as Route;

  const here = rows
    .map((row) => ({ row, group: groupOf(row) }))
    .filter((item): item is { row: Derived; group: string } => item.group !== null);
  const categoryOf = (row: Derived) => row.creator.category || NO_CATEGORY;
  const sourceOf = (row: Derived) => row.creator.source_type ?? "none";
  const matches = (row: Derived) =>
    (category === "all" || categoryOf(row) === category) &&
    (source === "all" || sourceOf(row) === source) &&
    (check === "all" || row.creator.check_status === check);
  const filtered = here.filter((item) => matches(item.row));
  const scope = current === "all" ? here : here.filter((item) => item.group === current);

  const tally = (items: Derived[], pick: (row: Derived) => string) =>
    items.reduce<Record<string, number>>((acc, row) => {
      const key = pick(row);
      acc[key] = (acc[key] ?? 0) + 1;
      return acc;
    }, {});
  const categoryCounts = tally(
    scope.map((item) => item.row).filter((row) => source === "all" || sourceOf(row) === source),
    categoryOf,
  );
  const sourceCounts = tally(
    scope.map((item) => item.row).filter((row) => category === "all" || categoryOf(row) === category),
    sourceOf,
  );
  const checkCounts = tally(
    scope.map((item) => item.row),
    (row) => row.creator.check_status,
  );
  const categoryOptions = [...CATEGORIES, NO_CATEGORY].filter((key) => categoryCounts[key] || category === key);
  const sourceOptions = SOURCES.filter((key) => sourceCounts[key] || source === key);

  const head = HEADS[columns];
  const line = (row: Derived) => (
    <RowLink key={row.creator.id} id={row.creator.id} className={head.cls}>
      <Cells row={row} columns={columns} entries={byCreator.get(row.creator.id) ?? []} />
    </RowLink>
  );

  let body: ReactNode;
  if (current === "all") {
    body = groups.map((group) => {
      const list = filtered
        .filter((item) => item.group === group.key)
        .map((item) => item.row)
        .sort(byViews);
      if (list.length === 0) return null;
      return (
        <div key={group.key}>
          <div className="grp">
            <span style={{ fontWeight: 600, color: "var(--ink)", fontSize: 13 }}>
              {group.label} <span>{list.length}</span>
            </span>
            {list.length > 5 ? <Link href={href({ stage: group.key })}>See all {list.length}</Link> : null}
          </div>
          {list.slice(0, 5).map(line)}
        </div>
      );
    });
  } else {
    body = filtered
      .filter((item) => item.group === current)
      .map((item) => item.row)
      .sort(byViews)
      .map(line);
  }
  const hasRows = filtered.some((item) => current === "all" || item.group === current);

  return (
    <>
      <PageHead title={title} />
      <nav className="funnel" aria-label="Stage">
        <Link href={href({ stage: null })} aria-current={current === "all" ? "true" : undefined}>
          <b>{here.length}</b>
          <span>All</span>
        </Link>
        {groups.map((group) => {
          const list = here.filter((item) => item.group === group.key);
          return (
            <Link
              key={group.key}
              href={href({ stage: group.key })}
              aria-current={current === group.key ? "true" : undefined}
            >
              <b>{list.length}</b>
              <span>{group.label}</span>
            </Link>
          );
        })}
      </nav>
      {note}
      <div className="filters">
        <span>Data</span>
        <div className="fl">
          <Link className="f" href={href({ chk: null })} aria-current={check === "all" ? "true" : undefined}>
            All
          </Link>
          {CHECKS.map((key) => (
            <Link
              className="f"
              key={key}
              href={href({ chk: key })}
              aria-current={check === key ? "true" : undefined}
            >
              {key === "full_pass" ? "Clean" : CHECK_LABEL[key]}
              <i>{checkCounts[key] ?? 0}</i>
            </Link>
          ))}
        </div>
        <span>Category</span>
        <div className="fl">
          <Link className="f" href={href({ cat: null })} aria-current={category === "all" ? "true" : undefined}>
            All
          </Link>
          {categoryOptions.map((key) => (
            <Link
              className="f"
              key={key}
              href={href({ cat: key })}
              aria-current={category === key ? "true" : undefined}
            >
              {key === NO_CATEGORY ? "No category" : key}
              <i>{categoryCounts[key] ?? 0}</i>
            </Link>
          ))}
        </div>
        <span>Source</span>
        <div className="fl">
          <Link className="f" href={href({ src: null })} aria-current={source === "all" ? "true" : undefined}>
            All
          </Link>
          {sourceOptions.map((key) => (
            <Link
              className="f"
              key={key}
              href={href({ src: key })}
              aria-current={source === key ? "true" : undefined}
            >
              {SOURCE_LABEL[key]}
              <i>{sourceCounts[key] ?? 0}</i>
            </Link>
          ))}
        </div>
      </div>
      {isLoading || isError ? (
        <LoadState isLoading={isLoading} isError={isError} error={error} />
      ) : (
        <div className="sheet">
          <div className={`row ${head.cls} head`}>
            {head.labels.map((label, index) => (
              <span key={label} className={head.numeric.includes(index) ? "num" : undefined}>
                {label}
              </span>
            ))}
          </div>
          {hasRows ? body : <div className="empty">No one matches this filter. Try another category or source.</div>}
        </div>
      )}
    </>
  );
}
