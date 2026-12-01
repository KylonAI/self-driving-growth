"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import {
  Avatar,
  CategoryText,
  LoadState,
  MailMark,
  PageHead,
  ScreenMark,
  SourceChip,
  ThreadButton,
  creatorHref,
} from "@/components/desk/parts";
import { useActivities } from "@/lib/activities/client";
import { ACTIVITY_LABEL, type Activity } from "@/lib/activities/types";
import { useCreators, useUpdateCreator } from "@/lib/creators/client";
import {
  CALL_STATUSES,
  ROOM_STATUS,
  channelLabel,
  count,
  money,
  needsOutreachCall,
  needsReplyCall,
  patchForStatus,
  roomStatusOf,
  screenDetail,
  shortDate,
  subsShort,
  videoThumb,
  videoUrl,
  viewsShort,
  waitingToSend,
  type Derived,
  type RoomStatus,
} from "@/lib/creators/logic";
import type { CreatorPatch } from "@/lib/creators/types";

const byViews = (a: Derived, b: Derived) => (b.creator.median_views ?? 0) - (a.creator.median_views ?? 0);

/** A call made in this visit, kept so it can be taken back. */
interface Done {
  id: string;
  name: string;
  label: string;
  undo: CreatorPatch;
}

function statusText(status: RoomStatus): string {
  const { emoji, label } = ROOM_STATUS[status];
  return emoji ? `${emoji} ${label}` : label;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="fact">
      <small>{label}</small>
      <b>{children}</b>
    </span>
  );
}

/** Everything needed to judge one channel: who, numbers, first screen, what it is about, six latest covers. */
function CallCard({
  row,
  withPrice = false,
  aside,
  extra,
  actions,
}: {
  row: Derived;
  withPrice?: boolean;
  aside?: ReactNode;
  extra?: ReactNode;
  actions: ReactNode;
}) {
  const { creator } = row;
  const videos = creator.recent_videos.slice(0, 6);
  return (
    <article className="call">
      <header>
        <Avatar row={row} size={44} />
        <div className="callwho">
          <Link href={creatorHref(creator.id)}>{creator.name}</Link>
          {creator.channel_url ? (
            <a href={creator.channel_url} target="_blank" rel="noopener noreferrer">
              {channelLabel(creator.channel_url)}
            </a>
          ) : null}
        </div>
        <div className="facts">
          <CategoryText row={row} />
          <Fact label="Subscribers">{subsShort(creator.subscribers)}</Fact>
          <Fact label="Median views">{creator.median_views ? count(creator.median_views) : ""}</Fact>
          {withPrice ? (
            <>
              <Fact label="Target price">{row.target ? money(row.target) : ""}</Fact>
              {creator.quote_usd ? <Fact label="Their quote">{money(creator.quote_usd)}</Fact> : null}
            </>
          ) : null}
          <span className="fact screen" title={creator.check_note ?? undefined}>
            <small>Pre-check</small>
            <b>
              <ScreenMark row={row} />
              {screenDetail(creator)}
            </b>
          </span>
        </div>
        <div className="callside">
          {aside}
          <MailMark row={row} />
          <ThreadButton row={row} />
        </div>
      </header>
      {creator.content_note ? <p className="about">{creator.content_note}</p> : null}
      {videos.length ? (
        <div className="covers">
          {videos.map((video) => (
            <a key={video.id} href={videoUrl(video.id)} target="_blank" rel="noopener noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={videoThumb(video.id)} alt="" loading="lazy" referrerPolicy="no-referrer" />
              <b>{video.title}</b>
              <span>
                {[video.views != null ? `${viewsShort(video.views)} views` : "", shortDate(video.published)]
                  .filter(Boolean)
                  .join(", ")}
              </span>
            </a>
          ))}
        </div>
      ) : null}
      {extra}
      <div className="callacts">{actions}</div>
    </article>
  );
}

function LastLine({ activity }: { activity: Activity | undefined }) {
  if (!activity) return null;
  return (
    <p className="lastline">
      <b>
        {shortDate(activity.happened_on)} {ACTIVITY_LABEL[activity.kind]}
      </b>
      {activity.summary}
    </p>
  );
}

function DoneLines({ items, onUndo, busy }: { items: Done[]; onUndo: (item: Done) => void; busy: boolean }) {
  if (items.length === 0) return null;
  return (
    <div className="donelines">
      {items.map((item) => (
        <div key={item.id}>
          <span>
            <b>{item.name}</b>
            {item.label}
          </span>
          <button type="button" disabled={busy} onClick={() => onUndo(item)}>
            Undo
          </button>
        </div>
      ))}
    </div>
  );
}

export function TodayPage() {
  const { rows, isLoading, isError, error } = useCreators();
  const { byCreator } = useActivities();
  const update = useUpdateCreator();
  const [repliesDone, setRepliesDone] = useState<Done[]>([]);
  const [outreachDone, setOutreachDone] = useState<Done[]>([]);

  const replies = rows
    .filter((row) => needsReplyCall(row.creator))
    .sort(
      (a, b) =>
        (b.creator.reply_pending_on ?? "").localeCompare(a.creator.reply_pending_on ?? "") || byViews(a, b),
    );
  const outreach = rows.filter((row) => needsOutreachCall(row.creator)).sort(byViews);
  const queued = rows.filter((row) => waitingToSend(row.creator)).sort(byViews);

  const pickStatus = (row: Derived, status: RoomStatus) => {
    const { creator } = row;
    update.mutate(
      { id: creator.id, patch: patchForStatus(creator, status) },
      {
        onSuccess: () =>
          setRepliesDone((items) => [
            ...items.filter((item) => item.id !== creator.id),
            {
              id: creator.id,
              name: creator.name,
              label: statusText(status),
              undo: {
                reply_pending: true,
                stage: creator.stage,
                round_no: creator.round_no,
                decision: creator.decision,
              },
            },
          ]),
      },
    );
  };

  const pickOutreach = (row: Derived, call: "send" | "skip") => {
    const { creator } = row;
    update.mutate(
      { id: creator.id, patch: { outreach_call: call } },
      {
        onSuccess: () =>
          setOutreachDone((items) => [
            ...items.filter((item) => item.id !== creator.id),
            {
              id: creator.id,
              name: creator.name,
              label: call === "send" ? "Send" : "Skip",
              undo: { outreach_call: "pending", outreach_called_on: null },
            },
          ]),
      },
    );
  };

  const undo = (item: Done, clear: (id: string) => void) => {
    update.mutate({ id: item.id, patch: item.undo }, { onSuccess: () => clear(item.id) });
  };

  const nothing =
    replies.length + outreach.length + queued.length + repliesDone.length + outreachDone.length === 0;

  return (
    <>
      <PageHead title="Today" />
      {isLoading || isError ? (
        <LoadState isLoading={isLoading} isError={isError} error={error} />
      ) : nothing ? (
        <div className="sheet">
          <div className="empty">Nothing to decide today.</div>
        </div>
      ) : (
        <>
          {replies.length || repliesDone.length ? (
            <section>
              <h2 className="sec">
                Replies: pick a status<span>{replies.length}</span>
              </h2>
              {replies.map((row) => {
                const current = roomStatusOf(row.creator);
                return (
                  <CallCard
                    key={row.creator.id}
                    row={row}
                    withPrice
                    aside={
                      row.creator.reply_pending_on ? (
                        <span className="when">Replied {shortDate(row.creator.reply_pending_on)}</span>
                      ) : null
                    }
                    extra={<LastLine activity={byCreator.get(row.creator.id)?.[0]} />}
                    actions={CALL_STATUSES.map((status) => (
                      <button
                        key={status}
                        type="button"
                        className={status === "dropped" ? "pick quiet" : "pick"}
                        data-current={current === status ? "true" : undefined}
                        disabled={update.isPending}
                        onClick={() => pickStatus(row, status)}
                      >
                        {statusText(status)}
                      </button>
                    ))}
                  />
                );
              })}
              <DoneLines
                items={repliesDone}
                busy={update.isPending}
                onUndo={(item) =>
                  undo(item, (id) => setRepliesDone((items) => items.filter((entry) => entry.id !== id)))
                }
              />
            </section>
          ) : null}
          {outreach.length || outreachDone.length ? (
            <section>
              <h2 className="sec">
                New candidates: send or skip<span>{outreach.length}</span>
              </h2>
              {outreach.map((row) => (
                <CallCard
                  key={row.creator.id}
                  row={row}
                  aside={
                    row.creator.source_type && row.creator.source_type !== "none" ? <SourceChip row={row} /> : null
                  }
                  actions={
                    <>
                      <button
                        type="button"
                        className="pick go"
                        disabled={update.isPending}
                        onClick={() => pickOutreach(row, "send")}
                      >
                        Send
                      </button>
                      <button
                        type="button"
                        className="pick quiet"
                        disabled={update.isPending}
                        onClick={() => pickOutreach(row, "skip")}
                      >
                        Skip
                      </button>
                    </>
                  }
                />
              ))}
              <DoneLines
                items={outreachDone}
                busy={update.isPending}
                onUndo={(item) =>
                  undo(item, (id) => setOutreachDone((items) => items.filter((entry) => entry.id !== id)))
                }
              />
            </section>
          ) : null}
          {queued.length ? (
            <section>
              <h2 className="sec">
                Marked send, not sent yet<span>{queued.length}</span>
              </h2>
              <div className="sheet">
                {queued.map((row) => (
                  <div className="row rowlink gqueue" key={row.creator.id}>
                    <Link href={creatorHref(row.creator.id)} className="stretch" aria-label="Open this creator" />
                    <span className="who withava">
                      <Avatar row={row} />
                      <span>
                        <b>{row.creator.name}</b>
                      </span>
                    </span>
                    <CategoryText row={row} />
                    <span className="num subs">
                      <b>{row.creator.median_views ? count(row.creator.median_views) : ""}</b>
                    </span>
                    <span className={row.creator.email ? "qmail" : "qmail na"}>
                      {row.creator.email ? "Has email" : "No email found"}
                    </span>
                    <span className="due">
                      {row.creator.outreach_called_on ? `Marked ${shortDate(row.creator.outreach_called_on)}` : ""}
                    </span>
                    <ThreadButton row={row} />
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}
    </>
  );
}
