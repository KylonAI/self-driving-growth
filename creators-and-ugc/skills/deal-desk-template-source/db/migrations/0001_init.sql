-- YouTube deal desk: one row per YouTuber, plus a follow-up log.
-- Schema only. No rows are inserted; add your own creators through the App.

CREATE TABLE yt_creators (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  name VARCHAR(255) NOT NULL,
  channel_url VARCHAR(2048) NULL,
  agency VARCHAR(120) NULL,
  category VARCHAR(64) NULL,
  source_type VARCHAR(16) NULL DEFAULT 'none',
  source_detail VARCHAR(255) NULL,
  subscribers INTEGER NULL,
  median_views INTEGER NULL,
  views_measured_on DATE NULL,
  stage VARCHAR(16) NOT NULL DEFAULT 'listed',
  gate VARCHAR(16) NULL DEFAULT 'unscreened',
  quote_usd DECIMAL(12, 2) NULL,
  agreed_usd DECIMAL(12, 2) NULL,
  rate_card TEXT NULL,
  round_no INTEGER NOT NULL DEFAULT 0,
  next_step VARCHAR(500) NULL,
  next_due DATE NULL,
  last_contacted DATE NULL,
  decision VARCHAR(16) NULL,
  slot_month VARCHAR(7) NULL,
  slot_step VARCHAR(16) NULL,
  reopen_on DATE NULL,
  video_url VARCHAR(2048) NULL,
  published_on DATE NULL,
  real_views INTEGER NULL,
  signups INTEGER NULL,
  notes TEXT NULL,
  -- Fraud-check result and the room thread link.
  check_status VARCHAR(16) NOT NULL DEFAULT 'unchecked',
  check_note VARCHAR(500) NULL,
  thread_url VARCHAR(2048) NULL,
  -- Contact email and reply date.
  email VARCHAR(255) NULL,
  replied_on DATE NULL,
  -- Channel avatar and a snapshot of the latest long videos.
  channel_id VARCHAR(32) NULL,
  avatar_url VARCHAR(1024) NULL,
  recent_videos TEXT NULL,
  videos_checked_on DATE NULL,
  -- Today page: a reply waiting for a status call, a candidate waiting for a send or skip call.
  reply_pending BOOLEAN NOT NULL DEFAULT FALSE,
  reply_pending_on DATE NULL,
  outreach_call VARCHAR(16) NULL,
  outreach_called_on DATE NULL,
  content_note TEXT NULL
);

CREATE INDEX yt_creators_stage_idx ON yt_creators (stage);

-- One row per thing that happened with a YouTuber: an email out, a reply in,
-- a quote, a counter-offer, a call, a note.
CREATE TABLE yt_activities (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  creator_id VARCHAR(64) NOT NULL,
  kind VARCHAR(24) NOT NULL,
  happened_on DATE NOT NULL,
  summary TEXT NULL,
  amount_usd DECIMAL(12, 2) NULL,
  author VARCHAR(120) NULL
);

CREATE INDEX yt_activities_creator_idx ON yt_activities (creator_id, happened_on);
