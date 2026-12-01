# Launch numbers at 24 hours, 72 hours and 7 days

## Rows

Every launch marked Posted with an X post link gets one Launch Clicks row, created the first hour it is seen and linked to the launch. At 24 hours, 72 hours and 7 days after the post (the time is read from the post id) the row is refreshed and one card goes to the launch thread (or to `LAUNCH_THREAD` if you set one). A checkpoint that was already more than 3 hours past when the launch was first seen is skipped, not back-filled.

## What is read

From X, with the posting account's own key:
- Impressions, organic and paid (paid only when the post was promoted), profile clicks and link clicks. X only returns these private numbers to the account that made the post; for other accounts the row holds public views only and says so.
- The account's own reply in the conversation that carries the team's link, its impressions and link clicks.

From product analytics (PostHog in the template, through HogQL):
- People whose session started from X (referring domain exactly t.co, x.com or twitter.com, or `utm_source=x`) after the post, and whose first signup event is after both the post and their first visit from X. The team's own email domains are left out.
- Signups through the link: those who landed on the linked page (or carried its `utm_campaign`). Counted up to each checkpoint.
- All signups from X: counted until the next launch goes out, so two launches do not claim the same people.
- Home page signups from X, created (for example a workspace or project) and activated (for example sent a first message), using the event names you set.

## Writes

The Launch Clicks row; on the launch, views, link clicks (the reply's link first), signups, signups at the checkpoint and the read time, plus the posted time when it is empty. A source that fails is retried next hour. After 6 hours the card goes out with what is missing, and no stored number is replaced by an empty one. A launch marked Posted without a post link gets one note in the Room.

## Reading the numbers

Signups cluster in the first hours. Judge a launch on signups and activation against its own goal, not on views; compare launches only when their 7-day windows do not overlap (the calendar's `window_overlap` field is there for that note).
