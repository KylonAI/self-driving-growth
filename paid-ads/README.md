# Paid ads

Let the ad platforms learn from what people actually do after the click, and know when that signal breaks.

- **Real outcomes back to the platforms.** Signups, qualified signups, bookings and purchases from product analytics go to Meta's Conversions API and to Google Ads as click conversions, each sent once and only for people with ad consent. Meta gets the hashed email, phone and user id, the click and browser id cookies (fbc, fbp) and, for browser events, the IP address, user agent and page URL without its query string, when analytics has them (Meta's API asks for those unhashed). Google gets the click id and, if you turn it on, the hashed email.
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
| `meta-conversions.ts` | Hourly | Product analytics | Conversions API events (hashed email, phone and user id; fbc, fbp; IP, user agent and page URL for browser events), a message on failures and a daily count |
| `meta-feed-health.ts` | Daily | Product analytics, Meta dataset stats | A message only when an event is missing or far off |
| `google-offline-conversions.ts` | Daily | Product analytics | Click conversions to Google Ads (click id, time, value; hashed email if on), a message on failures and a daily count |
| `attribution-coverage.ts` | Weekly | Product analytics | One report |
| `ad-booking-alert.ts` | Every 15 minutes | Product analytics or the booking tool | One alert per booking from an ad |

## What has been tested

| What | How | Result |
| --- | --- | --- |
| All five templates | Strict TypeScript check against a small declaration of the Automation SDK | Pass |
| `meta-conversions.ts` | Dry run on real analytics data with the default 24-hour window, sending nothing to Meta. The project has no consent property, so `CONSENT_PROPERTY` was `''` for this run | 56 rows read (44 signups, 5 payments, 7 qualified signups), 53 would be sent, 3 skipped for no identifier, 0 errors (including the click-time lookup) |
| `meta-conversions.ts`, ledger | The same dry run with its state written to a local test file instead of the Automation's state, then run again reading that file | Second run: 0 queued, and the 3 skips were not counted again |
| `meta-conversions.ts`, send path | Run with every network call answered by an in-process fake (nothing sent anywhere) | Ledger saved before the post; a failed post resends nothing and the message is posted on the next run; a save that does not confirm fails the run; a missing token, 401 code 190, a wrong dataset and a retired API version stop sending without using a try; 5xx fails only after 3 tries; a rejected event fails at once and only Meta's code and subcode are stored; fbc uses the time the click id was first seen and is left out when older than 7 days or unknown; people without consent are skipped and counted; phone numbers come out as E.164 digits |
| `google-offline-conversions.ts` | Dry run on real analytics data, uploading nothing and signing in to nothing | 43 click conversions would be uploaded (42 workspace activations, 1 payment method added), 0 skipped, 0 errors. The 44 matching events include one person whose event fired twice, now one conversion |
| `google-offline-conversions.ts`, upload path | Run with every network call answered by an in-process fake | 401, 403, 400 and 404 on the whole request stop the upload without using a try; 5xx and unmatched partial failures fail only after 3 tries; one conversion per person and action |
| `meta-feed-health.ts` | Dry run, analytics side only (no Meta token in this run, so Meta was not called) | Yesterday's analytics counts read for all four mapped events, 0 errors. Parsing Meta's dataset stats and the comparison were checked only against an in-process fake stats response (a bucket outside the day ignored, a low and a missing event flagged), never against Meta |
| `attribution-coverage.ts` | Dry run on real analytics data, writing nothing | 205 signups last week, 60.5% explained (49.8% the week before); 5 unexplained pockets listed with masked paths; 0 errors |
| `ad-booking-alert.ts` | Dry run on 14 days of real analytics booking events, writing nothing | 9 bookings, 2 from ads, 0 errors. The capped-read cursor was checked with an in-process fake: 75 bookings over three capped runs, each handled once. The booking-tool (Cal.com) path type-checks but did not run |
| Not tested | A live send to Meta or Google from these templates; Meta's dataset stats with a real read token; the consent check on real data; the booking-tool path; the prompt |  |
