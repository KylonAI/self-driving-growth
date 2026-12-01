# Reminders

## Launch reminders (`launch-reminders.ts`)

Every morning in the team's planning time zone. It reads all launches and keeps those dated today or in the next 1, 2 or 3 days whose status is not posted or dropped. Nothing due, nothing posted.

The message groups launches by day (today first). Each launch is one line: a link to its record thread, platform, posting account, status and the planned post time. Under it:
- Copy: the hook, or the first paragraph of the content, cut at 140 characters.
- Assets: up to three links from the assets field (markdown links, web links or workspace file links), then "and N more".
- Link: the first link in the CTA, else the landing page.
- "Owner not set" when nobody owns it, and "Still an idea" for status idea.

Empty fields say "still empty", so a gap is visible three days ahead instead of on the day. Change `DAYS_AHEAD`, `MENTION` and the label maps at the top to match the team.

## Weekly series reminder (`weekly-series-reminder.ts`)

For posts that go out every week, such as a feature post and an integration post. Each series in `SERIES` names its owner, type, posting account and a phrase that identifies it in titles.

Every Monday in the team's time zone, for each series it looks for this week's record in this order: the record it created for this week before (kept in state), a record whose title carries "week of <Monday as YYYY-MM-DD>", a record of the series dated this week, then a launch of the same type owned by the series owner and dated this week. When none exists it creates one with status idea and no date, titled "<Series> · week of <YYYY-MM-DD> (topic open)", numbered when the series is numbered. It never edits or deletes a record.

Each owner gets one message: this week's record and what is still open (topic, day, hook), and how last week's went (posted or not, post link, views, signups). The message is posted before state is saved, so a failed post does not lose the week.
