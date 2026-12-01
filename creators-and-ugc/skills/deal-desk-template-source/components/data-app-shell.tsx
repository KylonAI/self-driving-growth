"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Route } from "next";
import type { ReactNode } from "react";
import { useCreators } from "@/lib/creators/client";
import { isAbandoned, needsOutreachCall, needsReplyCall, onRoster, talkStatusOf } from "@/lib/creators/logic";

type DeskView = "today" | "list" | "deals" | "review" | "expand";

const navigationItems: ReadonlyArray<{ value: DeskView; label: string; href: Route }> = [
  { value: "today", label: "Today", href: "/" },
  { value: "list", label: "List", href: "/list" as Route },
  { value: "deals", label: "In talks", href: "/deals" as Route },
  { value: "review", label: "Friday review", href: "/review" as Route },
  { value: "expand", label: "Sourcing", href: "/expand" as Route },
];

export interface DataAppShellProps {
  children: ReactNode;
}

function currentView(pathname: string): DeskView | null {
  for (const item of navigationItems) {
    if (item.href !== "/" && pathname.startsWith(item.href)) return item.value;
  }
  return pathname === "/" ? "today" : null;
}

export function DataAppShell({ children }: DataAppShellProps) {
  const pathname = usePathname();
  const { rows } = useCreators();

  if (pathname === "/present" || pathname.startsWith("/present/")) {
    return (
      <div className="yt">
        <main>{children}</main>
      </div>
    );
  }

  const view = currentView(pathname);
  const roster = rows.filter((row) => onRoster(row.creator) && !isAbandoned(row.creator));
  const talking = rows.filter((row) => talkStatusOf(row.creator) !== null);
  const calls = rows.filter((row) => needsReplyCall(row.creator) || needsOutreachCall(row.creator)).length;
  const badge: Record<DeskView, { text: string; hot?: boolean } | null> = {
    today: calls ? { text: String(calls), hot: true } : null,
    list: { text: String(roster.length) },
    deals: { text: String(talking.length) },
    review: null,
    expand: null,
  };

  return (
    <div className="yt">
      <div className="app">
        <aside className="rail">
          <div className="brand">
            YouTube Deal Desk
          </div>
          <nav id="nav" aria-label="Pages">
            {navigationItems.map((item) => {
              const mark = badge[item.value];
              return (
                <Link
                  key={item.value}
                  href={item.href}
                  className="nav"
                  aria-current={view === item.value ? "page" : undefined}
                >
                  {item.label}
                  {mark ? <i className={mark.hot ? "hot" : undefined}>{mark.text}</i> : null}
                </Link>
              );
            })}
          </nav>
        </aside>
        <main>{children}</main>
      </div>
    </div>
  );
}
