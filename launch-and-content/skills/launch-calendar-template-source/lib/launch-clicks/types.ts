/** One Launch Clicks row (this App's launch_clicks table), as shown on a launch page. */
export type LaunchClicks = {
  name: string | null;
  postUrl: string | null;
  account: string | null;
  impressions: number | null;
  promotedImpressions: number | null;
  profileClicks: number | null;
  linkClicks: number | null;
  replyLinkClicks: number | null;
  xSignups: number | null;
  replyLinkSignups: number | null;
  activatedSignups: number | null;
  boosted: boolean | null;
  signupsUntil: string | null;
  readAt: string | null;
  note: string | null;
};

export type LaunchClicksResponse =
  | { status: "matched"; clicks: LaunchClicks }
  | { status: "no_post_url" }
  | { status: "not_found" }
  | { status: "unavailable" };
