# Paid ads

Let the ad platforms learn from what people actually do after the click, and know when that signal breaks.

- **Real outcomes back to the platforms.** Signups, qualified signups, bookings and purchases from product analytics go to Meta's Conversions API and to Google Ads as click conversions, with hashed identifiers only and each conversion sent once.
- **A daily check that the signal arrives.** Each event is compared with what reached Meta; a missing or far-off event gets one message with the likely cause.
- **Attribution you can trust, and fast follow-up.** A weekly report of how much of signup traffic can be attributed and where the gaps are, and an alert when someone who came from an ad books a meeting.

Nothing here changes budgets, bids, ad status or creatives.

## What is inside

| Path | What it is |
| --- | --- |
| [skills/paid-ads-practice](skills/paid-ads-practice/) | The skill an agent follows to set it up, five Automation templates, one prompt and the references |

The per-client weekly ads report is in [marketing-agencies](https://github.com/KylonAI/self-driving-business/tree/main/marketing-agencies) in KylonAI/self-driving-business.

## Set it up for a client

1. Add `skills/paid-ads-practice` as a skill and ask the agent to set it up. It asks for the analytics events, the ad accounts and their keys (stored in Connections), the team's own domains and the Room, one at a time.
2. The templates ship with `DRY_RUN = true`. Run each once, read the log, then switch it off and schedule it.

Automation templates (`skills/paid-ads-practice/code/automations/`):

| Template | Schedule | Reads | Writes |
| --- | --- | --- | --- |
| `meta-conversions.ts` | Hourly | Product analytics | Conversions API events (hashed identifiers), a message on failures and a daily count |
| `meta-feed-health.ts` | Daily | Product analytics, Meta dataset stats | A message only when an event is missing or far off |
| `google-offline-conversions.ts` | Daily | Product analytics | Click conversions to Google Ads, a message on failures and a daily count |
| `attribution-coverage.ts` | Weekly | Product analytics | One report |
| `ad-booking-alert.ts` | Every 15 minutes | Product analytics or the booking tool | One alert per booking from an ad |

## What has been tested

| What | How | Result |
| --- | --- | --- |
| All five templates | Strict TypeScript check against a small declaration of the Automation SDK | Pass |
| `meta-conversions.ts` | Dry runs on real analytics data, sending nothing to Meta | 3-hour window: 8 events would be sent (6 signups, 1 payment, 1 qualified signup), 0 errors. 24-hour window: 60 built, 57 would be sent, 3 skipped for no identifier; a rerun with that ledger queued 0 |
| `google-offline-conversions.ts` | Dry run on real analytics data, uploading nothing; the upload path once more with every network call mocked | 44 click conversions would be uploaded (the same rows a live upload read), 0 skipped, 0 errors; partial failures, retries, team-domain and click-window skips behave as documented |
| `meta-feed-health.ts` | Dry run, analytics side only | Yesterday's analytics counts read; the Meta stats read needs a token with read permission on the dataset, which the test token lacked, so the comparison was checked against a local fake stats server only |
| `attribution-coverage.ts` | Dry run on real analytics data, writing nothing | 205 signups last week, 60.5% explained (49.8% the week before); 5 unexplained pockets listed; 0 errors |
| `ad-booking-alert.ts` | Dry run on real analytics booking events, writing nothing | 9 bookings over 14 days, 2 from ads; a rerun found 0 new. The booking-tool (Cal.com) path type-checks but did not run |
| Not tested | A live send to Meta or Google from these templates; Meta's dataset stats response with a real read token; the booking-tool path; the prompt |  |
