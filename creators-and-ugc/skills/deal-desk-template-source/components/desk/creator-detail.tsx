"use client";

import Link from "next/link";
import type { Route } from "next";
import { ActivityLog } from "@/components/desk/activity-log";
import { DecisionButtons } from "@/components/desk/pages";
import { Avatar, CategoryText, CheckChip, LaneChip, LoadState, Ruler, SourceChip } from "@/components/desk/parts";
import { useKylonWorkspaceContext } from "@/components/providers/kylon-workspace-provider";
import { creatorEntityId, useCreators, useRefreshMedia } from "@/lib/creators/client";
import {
  CONTACT_LABEL,
  contactOf,
  count,
  money,
  roomStatusText,
  videoThumb,
  videoUrl,
  viewsShort,
  type Derived,
} from "@/lib/creators/logic";
import { appRecordThreadHref, openKylonUrl } from "@/lib/kylon/bridge";

function ThreadBar({ creatorId, threadUrl }: { creatorId: string; threadUrl: string | null }) {
  const workspace = useKylonWorkspaceContext();
  if (!workspace && !threadUrl) return null;
  const linked =
    threadUrl && threadUrl.startsWith("/") && workspace ? `${workspace.productUrl}${threadUrl}` : threadUrl;
  const href = linked || (workspace ? appRecordThreadHref(workspace, creatorEntityId, creatorId) : "");
  return (
    <div className="threadbar">
      <b>This creator's thread</b>
      <a
        className="btn"
        href={href}
        onClick={(event) => {
          if (openKylonUrl(href)) event.preventDefault();
        }}
      >
        Open thread
      </a>
    </div>
  );
}

function RecentVideos({ row }: { row: Derived }) {
  const { creator } = row;
  const refresh = useRefreshMedia();
  const videos = creator.recent_videos.slice(0, 6);
  return (
    <>
      <h3 className="vidhead">
        Latest 6 videos
        <span>
          {creator.videos_checked_on ? `Checked ${creator.videos_checked_on}` : "Not checked yet"}
          <button type="button" className="x" disabled={refresh.isPending} onClick={() => refresh.mutate(creator.id)}>
            {refresh.isPending ? "Checking" : "Check again"}
          </button>
        </span>
      </h3>
      {refresh.isError ? (
        <p className="msg err">{refresh.error instanceof Error ? refresh.error.message : "Lookup failed"}</p>
      ) : null}
      {videos.length ? (
        <div className="vids">
          {videos.map((video) => (
            <a key={video.id} href={videoUrl(video.id)} target="_blank" rel="noopener noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={videoThumb(video.id)} alt="" loading="lazy" referrerPolicy="no-referrer" />
              <b>{video.title}</b>
              <span>
                {video.published}
                {video.views != null ? `, ${viewsShort(video.views)} views` : ""}
              </span>
            </a>
          ))}
        </div>
      ) : null}
    </>
  );
}

function Summary({ row }: { row: Derived }) {
  const { creator } = row;
  const round = creator.round_no;
  const negotiating = row.lane === "B" || row.lane === "C";
  const roundClass = (index: number) => (round > index ? "done" : round === index && negotiating ? "now" : undefined);
  const noHaggle = row.tier === "A" && round === 0;

  return (
    <div className="panel">
      <ThreadBar creatorId={creator.id} threadUrl={creator.thread_url} />
      <div className="kv">
        <div>
          <span>Median views</span>
          <b>{creator.median_views ? count(creator.median_views) : "Not measured"}</b>
        </div>
        <div>
          <span>Their quote</span>
          <b>{creator.quote_usd ? money(creator.quote_usd) : "No quote yet"}</b>
        </div>
        <div>
          <span>Target price</span>
          <b>{row.target ? money(row.target) : "Cannot calculate"}</b>
        </div>
      </div>
      <Ruler row={row} big />
      {creator.content_note ? <p className="about">{creator.content_note}</p> : null}
      <RecentVideos row={row} />
      <div className="kv contactkv">
        <div>
          <span>Email</span>
          {creator.email ? (
            <a href={`mailto:${creator.email}`} onClick={(event) => event.stopPropagation()}>
              {creator.email}
            </a>
          ) : (
            <b className="na">None</b>
          )}
        </div>
        <div>
          <span>Outreach</span>
          <b>
            {CONTACT_LABEL[contactOf(creator)]}
            {creator.last_contacted ? `, last ${creator.last_contacted}` : ""}
          </b>
        </div>
        <div>
          <span>Reply</span>
          <b className={creator.replied_on ? undefined : "na"}>{creator.replied_on ?? (contactOf(creator) === "replied" ? "Replied, date not recorded" : "No reply yet")}</b>
        </div>
      </div>
      <h3>Fake-views check</h3>
      <p style={{ margin: 0 }}>
        <CheckChip row={row} />
        {creator.check_note ? <span className="note"> {creator.check_note}</span> : null}
      </p>
      <h3>Next step</h3>
      <div className="nextbox">
        <span>
          <b>{row.nextStep || "No next step"}</b>
          <br />
          <span className="note">{row.nextIsSuggested ? `Suggested by the rules. ${row.why}` : row.why}</span>
        </span>
      </div>
      <ActivityLog creatorId={creator.id} />
      {creator.rate_card ? (
        <>
          <h3>Their rate card</h3>
          <p style={{ margin: 0 }}>{creator.rate_card}</p>
        </>
      ) : null}
      <h3>Negotiation</h3>
      {noHaggle ? (
        <p className="note" style={{ margin: 0 }}>
          The quote is within the target line. No need to negotiate; move to contract.
        </p>
      ) : (
        <div className="rounds">
          <div className={roundClass(0)}>
            <b>Round 1: {round > 0 ? "countered" : `counter at the CPM target: ${row.offer ? money(row.offer) : "target price"}`}</b>
            <span>Reason: early-stage company, limited budget, want to test one video first and continue if it works.</span>
          </div>
          <div className={roundClass(1)}>
            <b>Round 2: meet halfway{row.midOffer ? ` at ${money(row.midOffer)}` : ""}</b>
            <span>Halfway between our round 1 price and their quote.</span>
          </div>
          <div className={roundClass(2)}>
            <b>Round 3: accept a 6 to 8 minute integration, then counter</b>
            <span>No dedicated video needed; the video can cover other products too.</span>
          </div>
          <div className={roundClass(3)}>
            <b>Round 4: ask the approver to decide the price</b>
            <span>Send the approver a card in this creator's thread with the quote, the first three rounds, median views and target price. They decide: accept, counter again or pause.</span>
          </div>
        </div>
      )}
      <h3>Your decision</h3>
      <DecisionButtons row={row} />
    </div>
  );
}

export function CreatorDetail({ creatorId, isolated = false }: { creatorId: string; isolated?: boolean }) {
  const { rows, isLoading, isError, error } = useCreators();
  const row = rows.find((item) => item.creator.id === creatorId);

  if (isLoading || isError) return <LoadState isLoading={isLoading} isError={isError} error={error} />;
  if (!row) {
    return (
      <div className="sheet">
        <div className="empty">
          YouTuber not found. It may have been deleted, or the link is wrong.
          {isolated ? null : (
            <>
              {" "}
              <Link href={"/list" as Route}>Back to list</Link>
            </>
          )}
        </div>
      </div>
    );
  }
  const { creator } = row;

  return (
    <>
      {isolated ? null : (
        <Link className="back" href={"/list" as Route}>
          Back to list
        </Link>
      )}
      <header className="bar">
        <Avatar row={row} size={56} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1>{creator.name}</h1>
          <div className="tags" style={{ marginBottom: 0 }}>
            <span className="chip">{roomStatusText(creator)}</span>
            {row.tier ? <LaneChip row={row} /> : null}
            <CheckChip row={row} />
            <CategoryText row={row} />
            <SourceChip row={row} />
            <span className="chip">{creator.agency ? `Via ${creator.agency}` : "Direct"}</span>
            {creator.channel_url ? (
              <a href={creator.channel_url} target="_blank" rel="noopener noreferrer">
                Open channel
              </a>
            ) : null}
          </div>
        </div>
      </header>
      <div className="detail single">
        <Summary row={row} />
      </div>
    </>
  );
}
