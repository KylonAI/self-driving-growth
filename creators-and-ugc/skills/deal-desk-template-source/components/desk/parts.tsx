"use client";

import Link from "next/link";
import { useKylonWorkspaceContext } from "@/components/providers/kylon-workspace-provider";
import { appRecordThreadHref, openKylonUrl, type KylonWorkspaceContext } from "@/lib/kylon/bridge";
import type { Creator } from "@/lib/creators/types";
import type { Route } from "next";
import type { ReactNode } from "react";
import {
  CHECK_LABEL,
  GATE_LABEL,
  LANE_LABEL,
  SCREEN_LABEL,
  SOURCE_LABEL,
  TIER_A_MAX,
  TIER_B_MAX,
  categoryTone,
  count,
  agoText,
  lastEmailOn,
  money,
  screenDetail,
  screenOf,
  shortDate,
  subscribersText,
  videoThumb,
  videoUrl,
  viewsShort,
  type Derived,
  type Screen,
} from "@/lib/creators/logic";

export function creatorHref(id: string): Route {
  return `/creators/${encodeURIComponent(id)}` as Route;
}

const RULER_MAX = 4;
const pct = (value: number) => (Math.min(value, RULER_MAX) / RULER_MAX) * 100;

/** Where the quote sits against the target price: green is tier A, amber is tier B. */
export function Ruler({ row, big = false }: { row: Derived; big?: boolean }) {
  const { creator, mult, target, tier } = row;
  if (mult == null || tier == null) {
    return (
      <span className="ruler na">
        <span className="txt">
          <span>{creator.median_views ? "" : "No median views"}</span>
          <span>{creator.quote_usd ? money(creator.quote_usd) : ""}</span>
        </span>
      </span>
    );
  }
  const left = Math.max(2, Math.min(98, pct(mult)));
  return (
    <span
      className={big ? "ruler big" : "ruler"}
      role="img"
      aria-label={`Quote is ${mult.toFixed(1)}x the target price`}
    >
      <span className="track">
        <span className="za" style={{ width: `${pct(TIER_A_MAX)}%` }} />
        <span
          className="zb"
          style={{ left: `${pct(TIER_A_MAX)}%`, width: `${pct(TIER_B_MAX) - pct(TIER_A_MAX)}%` }}
        />
      </span>
      <span className={`dot ${tier}`} style={{ left: `${left}%` }} />
      <span className="txt">
        <span>
          Quote <b>{money(creator.quote_usd)}</b> target {money(target)}
        </span>
        <b>{mult >= 10 ? "10x+" : `${mult.toFixed(1)}x`}</b>
      </span>
    </span>
  );
}

export function SourceChip({ row }: { row: Derived }) {
  const type = row.creator.source_type ?? "none";
  const detail = row.creator.source_detail;
  return (
    <span className={`src ${type}`} title={`${SOURCE_LABEL[type]}${detail ? ` ${detail}` : ""}`}>
      <b>{SOURCE_LABEL[type]}</b>
      {detail}
    </span>
  );
}

export function CategoryText({ row }: { row: Derived }) {
  const category = row.creator.category;
  const tone = categoryTone(category);
  return (
    <span>
      {category ? <span className={tone == null ? "cat" : `cat tone t${tone}`}>{category}</span> : null}
    </span>
  );
}

export function Avatar({ row, size = 32 }: { row: Derived; size?: number }) {
  const { avatar_url: url, name } = row.creator;
  if (!url) {
    return (
      <span className="ava" style={{ width: size, height: size, fontSize: size * 0.42 }} aria-hidden="true">
        {name.trim().slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="ava" src={url} alt="" width={size} height={size} loading="lazy" referrerPolicy="no-referrer" />
  );
}

/** Covers of the latest six long videos, as they were when the channel was looked up. */
export function Thumbs({ row }: { row: Derived }) {
  const videos = row.creator.recent_videos.slice(0, 6);
  if (videos.length === 0) return <span className="thumbs" />;
  return (
    <span className="thumbs lift">
      {videos.map((video) => (
        <a
          key={video.id}
          href={videoUrl(video.id)}
          target="_blank"
          rel="noopener noreferrer"
          title={`${video.title}\n${video.published}${video.views != null ? `, ${viewsShort(video.views)} views` : ""}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={videoThumb(video.id)} alt={video.title} loading="lazy" referrerPolicy="no-referrer" />
        </a>
      ))}
    </span>
  );
}

const VIEWS_LOG_MAX = Math.log10(600_000);

export function ViewsCell({ row }: { row: Derived }) {
  const views = row.creator.median_views;
  if (!views) {
    return (
      <span className="views">
        <small>Not measured</small>
      </span>
    );
  }
  const width = Math.max(4, Math.min(100, (Math.log10(views) / VIEWS_LOG_MAX) * 100));
  return (
    <span className="views">
      <b>{count(views)}</b>
      <u>
        <s style={{ width: `${width.toFixed(0)}%` }} />
      </u>
    </span>
  );
}

export function WhoCell({ row }: { row: Derived }) {
  const { creator } = row;
  const subs = subscribersText(creator.subscribers);
  return (
    <span className="who withava">
      <Avatar row={row} />
      <span>
        <b>{creator.name}</b>
        <span>
          {[creator.agency, subs].filter(Boolean).join(", ")}
          {creator.check_status !== "unchecked" ? (
            <em className={`chk ${creator.check_status}`}>{CHECK_LABEL[creator.check_status]}</em>
          ) : null}
        </span>
      </span>
    </span>
  );
}

export function CheckChip({ row }: { row: Derived }) {
  const status = row.creator.check_status;
  return <span className={`chip chk ${status}`}>{CHECK_LABEL[status]}</span>;
}

export function DueText({ row }: { row: Derived }) {
  if (row.lane === "live" || row.lane === "slot") return <span className="due" />;
  if (!row.due) {
    if (row.lane === "pool" || row.lane === "parked") return <span className="due" />;
    return <span className="due late">No contact logged</span>;
  }
  if (row.late) return <span className="due late">{row.lateDays} days overdue</span>;
  return <span className="due">Due {shortDate(row.due)}</span>;
}

/** The date of the latest email either way, and how long ago that was. */
export function LastEmail({
  row,
  activities,
}: {
  row: Derived;
  activities?: ReadonlyArray<{ kind: string; happened_on: string }>;
}) {
  const date = lastEmailOn(row.creator, activities);
  if (!date) return <span className="due" />;
  return (
    <span className="due ago" title={date}>
      {shortDate(date)}
      <small>{agoText(date)}</small>
    </span>
  );
}

const SCREEN_MARK: Record<Screen, string> = { pass: "✓", fail: "✕", todo: "" };

/** First-screen result as a mark: green tick, red cross, or an empty ring when not finished. */
export function ScreenMark({ row }: { row: Derived }) {
  const screen = screenOf(row.creator);
  return (
    <span
      className={`scr ${screen} lift`}
      title={`Pre-check: ${SCREEN_LABEL[screen]}. ${screenDetail(row.creator)}`}
      aria-label={`Pre-check: ${SCREEN_LABEL[screen]}`}
    >
      {SCREEN_MARK[screen]}
    </span>
  );
}

export function NextCell({ row, withWhy = false }: { row: Derived; withWhy?: boolean }) {
  return (
    <span className="next">
      {row.nextStep}
      {withWhy && row.why ? <span>{row.nextIsSuggested ? `Suggested. ${row.why}` : row.why}</span> : null}
    </span>
  );
}

export function LaneChip({ row }: { row: Derived }) {
  const tiered = row.lane === "A" || row.lane === "B" || row.lane === "C";
  const round = row.creator.round_no;
  return (
    <span className={`chip ${tiered ? row.lane : ""}`}>
      {LANE_LABEL[row.lane]}
      {round ? `, round ${round}` : ""}
    </span>
  );
}

export function GateText({ row }: { row: Derived }) {
  const gate = row.creator.gate ?? "unscreened";
  const cls = gate === "unscreened" ? "lib" : gate;
  return <span className={`gate ${cls}`}>{GATE_LABEL[gate]}</span>;
}

/**
 * A whole table row that opens the creator's page. The link is stretched over
 * the row; cells marked `lift` (video covers, the thread button) sit above it.
 */
export function RowLink({ id, className, children }: { id: string; className: string; children: ReactNode }) {
  return (
    <div className={`row rowlink ${className}`}>
      <Link href={creatorHref(id)} className="stretch" aria-label="Open this creator" />
      {children}
    </div>
  );
}

/** This YouTuber's thread in the room: the one filled in, else the record's own thread. */
export function threadHrefOf(workspace: KylonWorkspaceContext | null, creator: Creator): string {
  const filled = creator.thread_url;
  if (filled) return filled.startsWith("/") && workspace ? `${workspace.productUrl}${filled}` : filled;
  return workspace ? appRecordThreadHref(workspace, "creators", creator.id) : "";
}

/** Has an email or not. The address itself matters to the agent, so it stays behind a hover. */
export function MailMark({ row }: { row: Derived }) {
  const email = row.creator.email;
  if (!email) return <span />;
  return (
    <span className="mailmark lift" title={email} aria-label={`Email ${email}`}>
      <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true">
        <rect x="2.5" y="4.5" width="15" height="11" rx="1.8" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="m3 6 7 5 7-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export function ThreadButton({ row }: { row: Derived }) {
  const workspace = useKylonWorkspaceContext();
  const href = threadHrefOf(workspace, row.creator);
  if (!href) return <span />;
  const started = Boolean(row.creator.thread_url);
  return (
    <a
      className={started ? "thr lift on" : "thr lift"}
      href={href}
      title={started ? "Open this creator's thread" : "Start a thread for this creator in the room"}
      aria-label={`Thread for ${row.creator.name}`}
      onClick={(event) => {
        if (openKylonUrl(href)) event.preventDefault();
      }}
    >
      <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true">
        <path
          d="M4 4h12a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 16 14H9l-3.5 3v-3H4a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 4 4Z"
          fill={started ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
    </a>
  );
}

export function PageHead({ title }: { title: string }) {
  return (
    <header className="bar">
      <h1>{title}</h1>
    </header>
  );
}

export function LoadState({ isLoading, isError, error }: { isLoading: boolean; isError: boolean; error: unknown }) {
  if (isError) {
    return (
      <div className="sheet">
        <div className="empty">
          Could not load the list. {error instanceof Error ? error.message : ""} Refresh to try again.
        </div>
      </div>
    );
  }
  if (isLoading) {
    return (
      <div className="sheet" aria-busy="true">
        {Array.from({ length: 8 }, (_, index) => (
          <div className="skel" key={index} />
        ))}
      </div>
    );
  }
  return null;
}
