"use client";

import Link from "next/link";
import type { Route } from "next";
import {
  DueText,
  LaneChip,
  LastEmail,
  LoadState,
  NextCell,
  PageHead,
  RowLink,
  Ruler,
  ThreadButton,
  ViewsCell,
  WhoCell,
  creatorHref,
} from "@/components/desk/parts";
import { bookedIn, monthLabel, slotMonth } from "@/components/desk/slot-meter";
import { StagePage } from "@/components/desk/stage-page";
import { useActivities } from "@/lib/activities/client";
import { ACTIVITY_LABEL, type Activity } from "@/lib/activities/types";
import { useCreators, useUpdateCreator } from "@/lib/creators/client";
import {
  MONTHLY_SLOTS,
  ROOM_STATUS,
  SLOT_STEPS,
  TALK_STATUSES,
  count,
  isAbandoned,
  money,
  roomStatusOf,
  shortDate,
  talkStatusOf,
  type Derived,
} from "@/lib/creators/logic";
import type { CreatorDecision } from "@/lib/creators/types";

const byViews = (a: Derived, b: Derived) => (b.creator.median_views ?? 0) - (a.creator.median_views ?? 0);

function DeskRow({ row }: { row: Derived }) {
  return (
    <RowLink id={row.creator.id} className="">
      <WhoCell row={row} />
      <span>
        <LaneChip row={row} />
      </span>
      <Ruler row={row} />
      <NextCell row={row} withWhy />
      <DueText row={row} />
    </RowLink>
  );
}

const DESK_HEAD = (
  <div className="row head">
    <span>Channel</span>
    <span>Stage</span>
    <span>Quote vs target</span>
    <span>Next step</span>
    <span className="num">Date</span>
  </div>
);

export function PoolPage() {
  return (
    <StagePage
      title="Candidate pool"
      columns="pool"
      groups={[
        { key: "pass", label: "Passed three checks, ready to send" },
        { key: "maybe", label: "Maybe" },
        { key: "unscreened", label: "Not screened" },
      ]}
      groupOf={(row) => (row.lane === "pool" ? (row.creator.gate ?? "unscreened") : null)}
    />
  );
}

export function OutreachPage() {
  return (
    <StagePage
      title="Outreach"
      columns="outreach"
      groups={[{ key: "sent", label: "First email sent, waiting for reply" }]}
      groupOf={(row) => (row.lane === "sent" ? row.lane : null)}
    />
  );
}

/** Everyone on the roster who wrote back and is still in play. */
export function DealsPage() {
  return (
    <StagePage
      title="In talks"
      columns="deals"
      groups={TALK_STATUSES.map((key) => ({ key, label: `${ROOM_STATUS[key].emoji} ${ROOM_STATUS[key].label}` }))}
      groupOf={(row) => talkStatusOf(row.creator)}
    />
  );
}

export function SlotsPage() {
  const { rows, isLoading, isError, error } = useCreators();
  const month = slotMonth();
  const booked = bookedIn(rows, month);
  const otherMonths = rows.filter((row) => row.lane === "slot" && row.creator.slot_month !== month);
  const won = rows.filter((row) => row.lane === "won").sort(byViews);
  const openSlots = Math.max(0, MONTHLY_SLOTS - booked.length);

  return (
    <>
      <PageHead title="This month's slots" />
      {isLoading || isError ? (
        <LoadState isLoading={isLoading} isError={isError} error={error} />
      ) : (
        <>
          <div className="slots">
            {booked.map((row, index) => {
              const stepIndex = SLOT_STEPS.findIndex(([key]) => key === row.creator.slot_step);
              return (
                <Link key={row.creator.id} href={creatorHref(row.creator.id)} className="slot">
                  <span className="no">
                    {monthLabel(month)} slot {index + 1}
                  </span>
                  <h3>{row.creator.name}</h3>
                  <span className="meta">
                    {money(row.creator.agreed_usd ?? row.creator.quote_usd) || "No price yet"}
                    {row.creator.median_views ? `, median views ${count(row.creator.median_views)}` : ""}
                  </span>
                  {row.creator.next_step ? <span className="meta">{row.creator.next_step}</span> : null}
                  <span className="steps">
                    {SLOT_STEPS.map(([key, label], position) => (
                      <span
                        key={key}
                        className={position < stepIndex ? "done" : position === stepIndex ? "now" : undefined}
                      >
                        {label}
                      </span>
                    ))}
                  </span>
                </Link>
              );
            })}
            {Array.from({ length: openSlots }, (_, index) => (
              <div className="slot open" key={`open-${index}`}>
                <span className="no">
                  {monthLabel(month)} slot {booked.length + index + 1}
                </span>
                <h3>Open</h3>
                <span className="meta">Pick someone from Agreed, not scheduled or from tier A.</span>
                <span style={{ marginTop: 12 }}>
                  <Link className="btn ghost" href={"/review" as Route}>
                    Pick in Friday review
                  </Link>
                </span>
              </div>
            ))}
          </div>
          {otherMonths.length ? (
            <>
              <h2 className="sec">
                Slots in other months<span>{otherMonths.length}</span>
              </h2>
              <div className="sheet">
                {DESK_HEAD}
                {otherMonths.map((row) => (
                  <DeskRow key={row.creator.id} row={row} />
                ))}
              </div>
            </>
          ) : null}
          <h2 className="sec">
            Agreed, not scheduled<span>{won.length}</span>
          </h2>
          <div className="sheet">
            {DESK_HEAD}
            {won.length ? (
              won.map((row) => <DeskRow key={row.creator.id} row={row} />)
            ) : (
              <div className="empty">No one is agreed and waiting for a slot yet.</div>
            )}
          </div>
        </>
      )}
    </>
  );
}

const DECISIONS: ReadonlyArray<readonly [CreatorDecision, string]> = [
  ["must", "Must do"],
  ["backup", "Backup"],
  ["drop", "Drop"],
];

export function DecisionButtons({ row }: { row: Derived }) {
  const update = useUpdateCreator();
  const current = row.creator.decision;
  return (
    <span className="seg" role="group" aria-label={`Decision for ${row.creator.name}`}>
      {DECISIONS.map(([value, label]) => (
        <button
          key={value}
          type="button"
          data-v={value}
          aria-pressed={current === value}
          disabled={update.isPending}
          onClick={() =>
            update.mutate({ id: row.creator.id, patch: { decision: current === value ? null : value } })
          }
        >
          {label}
        </button>
      ))}
    </span>
  );
}

const SLOT_STEP_LABEL = new Map<string, string>(SLOT_STEPS.map(([key, label]) => [key, label]));

function progressText(row: Derived): string {
  const { slot_month: month, slot_step: step } = row.creator;
  const parts = [month ? monthLabel(month) : "", step ? (SLOT_STEP_LABEL.get(step) ?? "") : ""].filter(Boolean);
  return parts.join(", ");
}

function ReviewRow({ row, entries, confirmed }: { row: Derived; entries: Activity[]; confirmed: boolean }) {
  const { creator } = row;
  const last = entries[0];
  return (
    <RowLink id={creator.id} className="grev">
      <WhoCell row={row} />
      <ViewsCell row={row} />
      {confirmed ? (
        <span className="price">
          <b>{money(creator.agreed_usd ?? creator.quote_usd)}</b>
          <span>{creator.agreed_usd ? "Agreed price" : creator.quote_usd ? "Their quote, no agreed price yet" : ""}</span>
        </span>
      ) : (
        <Ruler row={row} />
      )}
      <span className="next">
        {confirmed ? progressText(row) : creator.round_no ? `Round ${creator.round_no}` : ""}
      </span>
      <span className={last ? "last" : "last na"} title={last?.summary ?? undefined}>
        {last ? (
          <>
            <b>
              {shortDate(last.happened_on)} {ACTIVITY_LABEL[last.kind]}
            </b>
            {last.summary ? <span>{last.summary}</span> : null}
          </>
        ) : null}
      </span>
      <LastEmail row={row} activities={entries} />
      <ThreadButton row={row} />
    </RowLink>
  );
}

const REVIEW_HEAD = (
  <div className="row grev head">
    <span>Channel</span>
    <span className="num">Median views</span>
    <span>Price</span>
    <span>Progress</span>
    <span>Latest entry</span>
    <span className="num">Last email</span>
    <span />
  </div>
);

/** Friday review: who we are haggling with, and who is agreed and being scheduled or briefed. Published ones are out. */
export function ReviewPage() {
  const { rows, isLoading, isError, error } = useCreators();
  const { byCreator } = useActivities();
  const active = rows.filter((row) => !isAbandoned(row.creator));
  const haggling = active.filter((row) => roomStatusOf(row.creator) === "haggling").sort(byViews);
  const confirmed = active.filter((row) => roomStatusOf(row.creator) === "confirmed");
  const briefing = confirmed.filter((row) => row.creator.slot_month || row.creator.slot_step).sort(byViews);
  const scheduling = confirmed.filter((row) => !row.creator.slot_month && !row.creator.slot_step).sort(byViews);

  const groups: Array<{ key: string; label: string; list: Derived[]; confirmed: boolean }> = [
    { key: "haggling", label: "🔨 Negotiating", list: haggling, confirmed: false },
    { key: "scheduling", label: "✅ Deal confirmed, scheduling", list: scheduling, confirmed: true },
    { key: "briefing", label: "✅ Deal confirmed, working on content", list: briefing, confirmed: true },
  ];

  return (
    <>
      <PageHead title="Friday review" />
      {isLoading || isError ? (
        <LoadState isLoading={isLoading} isError={isError} error={error} />
      ) : (
        <div className="sheet">
          {REVIEW_HEAD}
          {groups.map((group) => (
            <div key={group.key}>
              <div className="grp">
                <span style={{ fontWeight: 600, color: "var(--ink)", fontSize: 13 }}>
                  {group.label} <span>{group.list.length}</span>
                </span>
              </div>
              {group.list.map((row) => (
                <ReviewRow
                  key={row.creator.id}
                  row={row}
                  entries={byCreator.get(row.creator.id) ?? []}
                  confirmed={group.confirmed}
                />
              ))}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
