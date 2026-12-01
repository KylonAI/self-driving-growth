import "server-only";

import { executeQuery, queryRows, type DbRow } from "@/lib/db";
import type { RecentVideo } from "@/lib/creators/types";

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const PAGE_HEADERS = {
  "user-agent": USER_AGENT,
  "accept-language": "en-US,en;q=0.9",
  cookie: "SOCS=CAI; CONSENT=YES+1",
};

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

async function fetchText(url: string, headers: Record<string, string>, timeoutMs: number): Promise<string> {
  const response = await fetch(url, {
    headers,
    redirect: "follow",
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`YouTube answered ${response.status}`);
  return response.text();
}

function isYouTubeUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === "youtube.com" || host.endsWith(".youtube.com");
  } catch {
    return false;
  }
}

/** Channel id and avatar from the public channel page. */
async function lookUpChannel(channelUrl: string): Promise<{ channelId: string | null; avatarUrl: string | null }> {
  const html = await fetchText(channelUrl, PAGE_HEADERS, 20_000);
  const canonical = html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{20,})"/);
  const fallback = canonical ? null : html.match(/"(?:externalId|channelId)":"(UC[\w-]{20,})"/);
  const image = html.match(/<meta property="og:image" content="([^"]+)"/);
  const avatar = image ? decodeEntities(image[1]).replace(/=s\d+-/, "=s176-") : null;
  return { channelId: canonical?.[1] ?? fallback?.[1] ?? null, avatarUrl: avatar };
}

function parseFeed(xml: string, take: number): RecentVideo[] {
  const videos: RecentVideo[] = [];
  for (const block of xml.split("<entry>").slice(1)) {
    const id = block.match(/<yt:videoId>([^<]+)</)?.[1];
    if (!id) continue;
    const views = block.match(/<media:statistics views="(\d+)"/)?.[1];
    videos.push({
      id,
      title: decodeEntities(block.match(/<title>([^<]*)</)?.[1] ?? ""),
      published: (block.match(/<published>([^<]+)</)?.[1] ?? "").slice(0, 10),
      views: views ? Number(views) : null,
    });
    if (videos.length >= take) break;
  }
  return videos;
}

/** The latest long videos. The UULF playlist is the channel's uploads without Shorts. */
async function latestVideos(channelId: string, take = 6): Promise<RecentVideo[]> {
  const feed = "https://www.youtube.com/feeds/videos.xml";
  const headers = { "user-agent": USER_AGENT };
  try {
    const longOnly = parseFeed(await fetchText(`${feed}?playlist_id=UULF${channelId.slice(2)}`, headers, 12_000), take);
    if (longOnly.length > 0) return longOnly;
  } catch {
    // Some channels have no long-video playlist; fall through to all uploads.
  }
  return parseFeed(await fetchText(`${feed}?channel_id=${channelId}`, headers, 12_000), take);
}

export interface MediaRefreshResult {
  id: string;
  name: string;
  ok: boolean;
  videos?: number;
  error?: string;
}

/** Look up one channel on YouTube and store its avatar and latest six long videos. */
export async function refreshCreatorMedia(id: string): Promise<MediaRefreshResult | null> {
  const rows = await queryRows<DbRow>(`SELECT id, name, channel_url, channel_id FROM yt_creators WHERE id = ?`, [id]);
  const row = rows[0];
  if (!row) return null;
  const name = String(row.name ?? "");
  const channelUrl = typeof row.channel_url === "string" ? row.channel_url.trim() : "";
  if (!channelUrl || !isYouTubeUrl(channelUrl)) {
    return { id, name, ok: false, error: "No YouTube channel link" };
  }
  try {
    const page = await lookUpChannel(channelUrl);
    const channelId = page.channelId ?? (typeof row.channel_id === "string" ? row.channel_id : null);
    if (!channelId) return { id, name, ok: false, error: "No channel id found on the channel page" };
    const videos = await latestVideos(channelId);
    await executeQuery(
      `UPDATE yt_creators SET channel_id = ?, avatar_url = COALESCE(?, avatar_url), recent_videos = ?, videos_checked_on = CURRENT_DATE, updated_at = now() WHERE id = ?`,
      [channelId, page.avatarUrl, JSON.stringify(videos), id],
    );
    return { id, name, ok: true, videos: videos.length };
  } catch (error) {
    return { id, name, ok: false, error: error instanceof Error ? error.message : "Could not read the channel" };
  }
}

/** Refresh several channels, a few at a time, stopping when the time budget runs out. */
export async function refreshManyCreatorMedia(options: {
  ids?: string[];
  onlyMissing: boolean;
  limit: number;
  budgetMs: number;
}): Promise<{ results: MediaRefreshResult[]; remaining: number }> {
  const candidates = await queryRows<DbRow>(
    `SELECT id FROM yt_creators WHERE channel_url IS NOT NULL AND channel_url <> ''${
      options.onlyMissing ? " AND videos_checked_on IS NULL" : ""
    } ORDER BY median_views DESC NULLS LAST, name ASC`,
  );
  let queue = candidates.map((row) => String(row.id));
  if (options.ids && options.ids.length > 0) {
    const wanted = new Set(options.ids);
    queue = options.onlyMissing ? queue.filter((id) => wanted.has(id)) : options.ids;
  }
  const total = queue.length;
  queue = queue.slice(0, options.limit);

  const deadline = Date.now() + options.budgetMs;
  const results: MediaRefreshResult[] = [];
  let next = 0;
  async function worker() {
    while (next < queue.length && Date.now() < deadline) {
      const id = queue[next++];
      const result = await refreshCreatorMedia(id);
      if (result) results.push(result);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  return { results, remaining: total - results.length };
}
