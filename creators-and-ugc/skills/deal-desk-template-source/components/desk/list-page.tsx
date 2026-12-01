"use client";

import Link from "next/link";
import type { Route } from "next";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Avatar, CategoryText, LoadState, MailMark, RowLink, ScreenMark, Thumbs, ThreadButton } from "@/components/desk/parts";
import { useActivities } from "@/lib/activities/client";
import type { Activity } from "@/lib/activities/types";
import { useCreators } from "@/lib/creators/client";
import {
  CATEGORIES,
  CONTACT_LABEL,
  SCREEN_LABEL,
  contactOf,
  count,
  isAbandoned,
  lastEmailOn,
  onRoster,
  roomStatusText,
  screenOf,
  shortDate,
  subsShort,
  type Contact,
  type Derived,
  type Screen,
} from "@/lib/creators/logic";
import { buildUrlStateHref, readUrlState } from "@/lib/url-state";

const CONTACTS = ["all", "waiting", "replied"] as const;
const SCREENS = ["all", "pass", "todo", "fail"] as const;
const EMAILS = ["all", "yes", "no"] as const;
const DROPPED = ["0", "1"] as const;
const NO_CATEGORY = "none";

function ContactText({ row, entries }: { row: Derived; entries: Activity[] }) {
  const contact = contactOf(row.creator);
  const date = lastEmailOn(row.creator, entries);
  return (
    <span className={`contact ${contact}`}>
      <b>
        {CONTACT_LABEL[contact]}
        {date ? <small title="Last email">{shortDate(date)}</small> : null}
      </b>
      <span>{roomStatusText(row.creator)}</span>
    </span>
  );
}

const HEAD = ["YouTuber", "Pre-check", "Latest 6", "Category", "Subscribers", "Median views", "Outreach and stage", "", ""];
const NUMERIC = [4, 5];

const byViews = (a: Derived, b: Derived) => (b.creator.median_views ?? 0) - (a.creator.median_views ?? 0);

export function ListPage() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { rows: everyone, isLoading, isError, error } = useCreators();
  const { byCreator } = useActivities();
  // The roster is everyone we have emailed. Candidates nobody wrote to stay out.
  const allRows = everyone.filter((row) => onRoster(row.creator));
  const [query, setQuery] = useState("");
  const showDropped = readUrlState(searchParams, "drop", DROPPED, "0") === "1";
  const droppedCount = allRows.filter((row) => isAbandoned(row.creator)).length;
  const rows = showDropped ? allRows : allRows.filter((row) => !isAbandoned(row.creator));

  const contact = readUrlState(searchParams, "c", CONTACTS, "all");
  const screen = readUrlState(searchParams, "scr", SCREENS, "all");
  const email = readUrlState(searchParams, "em", EMAILS, "all");
  const catParam = searchParams.get("cat");
  const category =
    catParam && (catParam === NO_CATEGORY || (CATEGORIES as readonly string[]).includes(catParam)) ? catParam : "all";

  const href = (patch: Record<string, string | null>) =>
    buildUrlStateHref({ pathname, search: searchParams.toString() }, patch) as Route;

  const categoryOf = (row: Derived) => row.creator.category || NO_CATEGORY;
  const hasEmail = (row: Derived) => Boolean(row.creator.email);
  const needle = query.trim().toLowerCase();
  const matchesText = (row: Derived) =>
    !needle ||
    row.creator.name.toLowerCase().includes(needle) ||
    (row.creator.email ?? "").toLowerCase().includes(needle);

  const passes = (row: Derived, skip: "c" | "scr" | "em" | "cat" | null) =>
    matchesText(row) &&
    (skip === "c" || contact === "all" || contactOf(row.creator) === contact) &&
    (skip === "scr" || screen === "all" || screenOf(row.creator) === screen) &&
    (skip === "em" || email === "all" || hasEmail(row) === (email === "yes")) &&
    (skip === "cat" || category === "all" || categoryOf(row) === category);

  const tally = <K extends string>(items: Derived[], pick: (row: Derived) => K) =>
    items.reduce<Partial<Record<K, number>>>((acc, row) => {
      const key = pick(row);
      acc[key] = (acc[key] ?? 0) + 1;
      return acc;
    }, {});

  const forContact = rows.filter((row) => passes(row, "c"));
  const contactCounts = tally<Contact>(forContact, (row) => contactOf(row.creator));
  const screenCounts = tally<Screen>(
    rows.filter((row) => passes(row, "scr")),
    (row) => screenOf(row.creator),
  );
  const forEmail = rows.filter((row) => passes(row, "em"));
  const withEmail = forEmail.filter(hasEmail).length;
  const categoryCounts = tally<string>(
    rows.filter((row) => passes(row, "cat")),
    categoryOf,
  );
  const categoryOptions = [...CATEGORIES, NO_CATEGORY].filter((key) => categoryCounts[key] || category === key);

  const shown = rows.filter((row) => passes(row, null)).sort(byViews);

  return (
    <>
      <header className="bar">
        <h1>List</h1>
        <div className="tools">
          {droppedCount ? (
            <Link className="f" href={href({ drop: showDropped ? null : "1" })} aria-current={showDropped ? "true" : undefined}>
              Dropped<i>{droppedCount}</i>
            </Link>
          ) : null}
          <input
            className="search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search channel or email"
            aria-label="Search by channel name or email"
          />
        </div>
      </header>
      <nav className="funnel" aria-label="Outreach status">
        {CONTACTS.map((key) => (
          <Link
            key={key}
            href={href({ c: key === "all" ? null : key })}
            aria-current={contact === key ? "true" : undefined}
          >
            <b>{key === "all" ? forContact.length : (contactCounts[key] ?? 0)}</b>
            <span>{key === "all" ? "All" : CONTACT_LABEL[key]}</span>
          </Link>
        ))}
      </nav>
      <div className="filters">
        <span>Pre-check</span>
        <div className="fl">
          {SCREENS.map((key) => (
            <Link
              className="f"
              key={key}
              href={href({ scr: key === "all" ? null : key })}
              aria-current={screen === key ? "true" : undefined}
            >
              {key === "all" ? "All" : SCREEN_LABEL[key]}
              {key === "all" ? null : <i>{screenCounts[key] ?? 0}</i>}
            </Link>
          ))}
        </div>
        <span>Email</span>
        <div className="fl">
          <Link className="f" href={href({ em: null })} aria-current={email === "all" ? "true" : undefined}>
            All
          </Link>
          <Link className="f" href={href({ em: "yes" })} aria-current={email === "yes" ? "true" : undefined}>
            Has email<i>{withEmail}</i>
          </Link>
          <Link className="f" href={href({ em: "no" })} aria-current={email === "no" ? "true" : undefined}>
            No email<i>{forEmail.length - withEmail}</i>
          </Link>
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
      </div>
      {isLoading || isError ? (
        <LoadState isLoading={isLoading} isError={isError} error={error} />
      ) : (
        <div className="sheet">
          <div className="row glist head">
            {HEAD.map((label, index) => (
              <span key={label} className={NUMERIC.includes(index) ? "num" : undefined}>
                {label}
              </span>
            ))}
          </div>
          {shown.length ? (
            shown.map((row) => (
              <RowLink key={row.creator.id} id={row.creator.id} className="glist">
                <span className="who withava">
                  <Avatar row={row} />
                  <span>
                    <b>{row.creator.name}</b>
                    {row.creator.agency ? <span>{row.creator.agency}</span> : null}
                  </span>
                </span>
                <ScreenMark row={row} />
                <Thumbs row={row} />
                <CategoryText row={row} />
                <span className="num subs">{subsShort(row.creator.subscribers)}</span>
                <span className="num subs">
                  <b>{row.creator.median_views ? count(row.creator.median_views) : ""}</b>
                </span>
                <ContactText row={row} entries={byCreator.get(row.creator.id) ?? []} />
                <MailMark row={row} />
                <ThreadButton row={row} />
              </RowLink>
            ))
          ) : (
            <div className="empty">No one matches this filter. Try another one.</div>
          )}
        </div>
      )}
    </>
  );
}
