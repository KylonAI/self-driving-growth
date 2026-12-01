"use client";

import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import type { LaunchClicks, LaunchClicksResponse } from "@/lib/launch-clicks/types";
import { Skeleton } from "@/components/ui/skeleton";

function useLaunchClicks(launchId: string, postUrl: string | null) {
  return useQuery({
    queryKey: queryKeys.launchClicks.detail(launchId, postUrl),
    staleTime: 60_000,
    queryFn: async (): Promise<LaunchClicksResponse> => {
      const response = await fetch(`/api/launches/${encodeURIComponent(launchId)}/clicks`, {
        headers: { accept: "application/json" },
      });
      if (!response.ok) throw new Error(`Request failed with status ${response.status}`);
      return (await response.json()) as LaunchClicksResponse;
    },
  });
}

const numberFormat = new Intl.NumberFormat("en-US");
const fmt = (value: number | null) => (value == null ? "—" : numberFormat.format(value));

function shortDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "America/Los_Angeles" }).format(date) + " PT";
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="text-body-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{value}</dd>
      {hint ? <dd className="mt-0.5 text-body-sm text-muted-foreground">{hint}</dd> : null}
    </div>
  );
}

function ClicksBody({ clicks }: { clicks: LaunchClicks }) {
  const linkClicks =
    clicks.linkClicks == null && clicks.replyLinkClicks == null
      ? null
      : (clicks.linkClicks ?? 0) + (clicks.replyLinkClicks ?? 0);
  const readAt = shortDate(clicks.readAt);
  const signupsUntil = shortDate(clicks.signupsUntil);
  return (
    <>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-5">
        <Stat
          label="Impressions"
          value={fmt(clicks.impressions)}
          hint={clicks.promotedImpressions ? `${fmt(clicks.promotedImpressions)} paid` : clicks.boosted ? "Boosted" : null}
        />
        <Stat label="Profile clicks" value={fmt(clicks.profileClicks)} />
        <Stat
          label="Link clicks"
          value={fmt(linkClicks)}
          hint={clicks.replyLinkClicks != null ? `${fmt(clicks.replyLinkClicks)} on the reply link` : null}
        />
        <Stat
          label="Signups from X"
          value={fmt(clicks.xSignups)}
          hint={clicks.replyLinkSignups != null ? `${fmt(clicks.replyLinkSignups)} through the reply link` : null}
        />
        <Stat label="Activated" value={fmt(clicks.activatedSignups)} />
      </dl>
      {clicks.note ? (
        <p className="mt-5 whitespace-pre-line text-body-sm text-muted-foreground">{clicks.note}</p>
      ) : null}
      {readAt || signupsUntil ? (
        <p className="mt-3 text-body-sm text-muted-foreground">
          {[readAt ? `Read ${readAt}` : null, signupsUntil ? `Signups counted until ${signupsUntil}` : null].filter(Boolean).join(" · ")}
        </p>
      ) : null}
    </>
  );
}

export function LaunchClicksSection({ launchId, postUrl }: { launchId: string; postUrl: string | null }) {
  const query = useLaunchClicks(launchId, postUrl);
  let body: React.ReactNode;
  if (query.isPending) body = <Skeleton aria-label="Loading launch clicks" className="h-20 w-full rounded-lg" />;
  else if (query.isError) body = <p className="text-body-sm text-destructive">Launch Clicks could not be read: {query.error.message}</p>;
  else if (query.data.status === "matched") body = <ClicksBody clicks={query.data.clicks} />;
  else {
    const message = {
      no_post_url: "No post link yet. Add it under Post link once the post is out and its numbers show here.",
      not_found: "No numbers for this post in Launch Clicks yet.",
      unavailable: "Launch Clicks could not be read right now. Refresh in a moment.",
    }[query.data.status];
    body = <p className="text-body-sm text-muted-foreground">{message}</p>;
  }
  return (
    <section aria-labelledby="launch-clicks-heading">
      <h2 id="launch-clicks-heading" className="mb-4 text-lg font-semibold tracking-tight">
        Launch Clicks
      </h2>
      {body}
    </section>
  );
}
