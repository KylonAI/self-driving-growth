"use client";

import { useState, type FormEvent } from "react";
import { useWorkspaceMemberProfiles } from "@/components/providers/kylon-workspace-provider";
import { useActivities, useAddActivity, useDeleteActivity } from "@/lib/activities/client";
import {
  ACTIVITY_EFFECT,
  ACTIVITY_KINDS,
  ACTIVITY_LABEL,
  type Activity,
  type ActivityKind,
} from "@/lib/activities/types";
import { money, todayIso } from "@/lib/creators/logic";

const WITH_AMOUNT: readonly ActivityKind[] = ["quote", "counter", "agreed"];

function Entry({ activity }: { activity: Activity }) {
  const members = useWorkspaceMemberProfiles();
  const remove = useDeleteActivity();
  const [confirming, setConfirming] = useState(false);
  const author = activity.author ? (members.get(activity.author)?.name ?? activity.author) : "";

  return (
    <li>
      <span className="when">{activity.happened_on}</span>
      <div>
        <span className={`chip act ${activity.kind}`}>{ACTIVITY_LABEL[activity.kind]}</span>
        {activity.amount_usd != null ? <b className="amt">{money(activity.amount_usd)}</b> : null}
        {activity.summary ? <p>{activity.summary}</p> : null}
        <small>
          {author ? `Logged by ${author}` : ""}
          <button
            type="button"
            className="x"
            disabled={remove.isPending}
            onClick={() => {
              if (confirming) remove.mutate(activity.id);
              else setConfirming(true);
            }}
            onBlur={() => setConfirming(false)}
          >
            {confirming ? "Click again to delete" : "Delete"}
          </button>
        </small>
      </div>
    </li>
  );
}

/** Everything that happened with one YouTuber, newest first, and a form to add an entry. */
export function ActivityLog({ creatorId }: { creatorId: string }) {
  const { byCreator, isLoading, isError } = useActivities();
  const add = useAddActivity();
  const [kind, setKind] = useState<ActivityKind>("email_received");
  const entries = byCreator.get(creatorId) ?? [];

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = event.currentTarget;
    const form = new FormData(target);
    const amountText = String(form.get("amount_usd") ?? "").trim();
    const summary = String(form.get("summary") ?? "").trim();
    add.mutate(
      {
        creator_id: creatorId,
        kind,
        happened_on: String(form.get("happened_on") ?? "") || todayIso(),
        summary: summary || null,
        amount_usd: WITH_AMOUNT.includes(kind) && amountText ? Number(amountText) : null,
      },
      { onSuccess: () => target.reset() },
    );
  }

  return (
    <>
      <h3>Follow-ups</h3>
      <form className="actform" onSubmit={onSubmit}>
        <label>
          What happened
          <select name="kind" value={kind} onChange={(event) => setKind(event.target.value as ActivityKind)}>
            {ACTIVITY_KINDS.map((value) => (
              <option key={value} value={value}>
                {ACTIVITY_LABEL[value]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Date
          <input name="happened_on" type="date" defaultValue={todayIso()} />
        </label>
        {WITH_AMOUNT.includes(kind) ? (
          <label>
            Amount (USD)
            <input name="amount_usd" type="number" min="0" step="1" />
          </label>
        ) : null}
        <label className="wide">
          Summary
          <textarea name="summary" placeholder="One or two sentences: what they said, what we replied" />
        </label>
        <div className="actions wide">
          <button className="btn" type="submit" disabled={add.isPending}>
            {add.isPending ? "Saving" : "Add entry"}
          </button>
          {add.isError ? (
            <span className="msg err">{add.error instanceof Error ? add.error.message : "Could not save"}</span>
          ) : (
            <span className="msg">{ACTIVITY_EFFECT[kind]}</span>
          )}
        </div>
      </form>
      {isError ? (
        <p className="note">Could not load follow-ups. Refresh to try again.</p>
      ) : isLoading ? (
        <p className="note">Loading follow-ups.</p>
      ) : entries.length ? (
        <ol className="acts">
          {entries.map((activity) => (
            <Entry key={activity.id} activity={activity} />
          ))}
        </ol>
      ) : (
        <p className="note">No entries yet. Starting with the first email, log one entry per exchange.</p>
      )}
    </>
  );
}
