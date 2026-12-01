# Ad booking alert

Template: `code/automations/ad-booking-alert.ts`. Run it every 15 minutes as an Automation in the Room where the team that takes sales calls works.

## What it watches

New meeting bookings from one of two sources (`BOOKING_SOURCE`):
- `'analytics'`: a booking event in product analytics (`BOOKING_EVENTS`, for example `meeting_booked` fired by your booking page). The booking id is the event's own id.
- `'calcom'`: the Cal.com API (v2 bookings, oldest first after the cursor). Cancelled and rejected bookings are skipped. The attendee's email is matched to a person in product analytics; the email is used only inside that query and is never logged or posted. A booking with no matching person is skipped.

Bookings by the team's own email domains (`TEAM_EMAIL_DOMAINS`) are skipped.

## How it decides what is worth a message

For each new booking it reads the person's paid page views in the 90 days before the booking (`TOUCH_LOOKBACK_DAYS`; a click id such as gclid, gbraid, fbclid, msclkid, or a paid `utm_medium` such as cpc or paid_social) and their first-touch properties (PostHog `$initial_*`). With the analytics source it also reads touch properties written onto the booking event (`TOUCH_PREFIXES`, for example `ft_` for first touch and `lt_` for last touch; the first prefix is treated as the first touch).

The same 90 days apply to every kind of touch. Page views use their own time; the person's initial touch uses the time the person was first seen; a touch written onto the booking event uses its time field (`TOUCH_TIME_FIELDS` after the prefix, for example `ft_first_seen_at` or `lt_touch_at`, ISO text or epoch). A touch on the event with no time counts only when the person was first seen within the 90 days, since no touch comes before that. Facebook adds `fbclid` to organic (unpaid) links too, so an unpaid Facebook visit can count as an ad click; remove `fbclid` from `CLICK_IDS` if that is noisy for you.

- First touch or any later touch was paid: one alert.
- No paid touch: nothing is posted; the booking is only marked as seen.
- The same person booking again within 6 hours (two booking events for one meeting) counts once.

Every booking id is kept in state (last 500), so a booking alerts once. Each run re-reads two hours before the last run to catch late events; the ids keep that from repeating.

A run handles at most 30 new bookings, oldest first. When more came in (or a read hit its cap), the cursor moves only to the last booking actually handled, the next run starts exactly there, and the alert says the rest are checked in the next run.

## What the message looks like

```
**Meeting booked after an ad click**: booked 28 Nov 2026, 20:02 (UTC)
- Ad: google / cpc, campaign "brand_search_us", ad "rsa_variant_b", term "crm for agencies", click id gclid
- Landing page: northwind.example/pricing
- Ad click to booking: 2 days after the first ad click, 3 h after the latest
- Touch: the first visit was not from an ad; a later visit was
- Booked via: /demo
```

With the Cal.com source the alert also shows the meeting time and the event type slug (for example `event type demo-30min`). It never shows the booking title, which in Cal.com holds attendee names. Paths in the alert have the query string removed and segments that look like an email or a long number masked. Several bookings in one run go in one message (up to 5 shown, then a count). `MENTION` is added at the end if set. Values from analytics go through the same cleaner as model text, so links, emails and mentions inside a campaign name are removed.

## Personal data

`SHOW_FIRST_NAME_AND_COMPANY` is `false` by default: the alert has no name, email or company. Set it to `true` to add the booker's first name and company only (from the analytics person properties `NAME_PROPERTY` and `COMPANY_PROPERTY`, or the Cal.com attendee name and booking field `COMPANY_PROPERTY`). Logs show counts only.

## Configuration

| Placeholder | Example |
| --- | --- |
| `BOOKING_SOURCE` | `'analytics'` or `'calcom'` |
| `BOOKING_EVENTS` | `['meeting_booked']` (analytics source) |
| `CALCOM_KEY_ENV` | `CALCOM_API_KEY` (name of the variable a Connection injects; calcom source) |
| `POSTHOG_HOST`, `POSTHOG_PROJECT_ID`, `POSTHOG_KEY_ENV` | `https://us.posthog.com`, `12345`, `POSTHOG_PERSONAL_API_KEY` |
| `TEAM_EMAIL_DOMAINS` | `['northwind.example']` |
| `TOUCH_PREFIXES` | `['ft_', 'lt_']` or `[]` (constant `TOUCH_TIME_FIELDS` names their time fields) |
| `REPORT_TIMEZONE` | `America/New_York` |
| `MENTION` | `'@Dana'` or `''` |

## Cost

Per run: one booking read (one HogQL query or one Cal.com request), plus, only when there are new bookings, one HogQL query for persons (Cal.com source) and two for touches. No data catalog or model calls.

## Failures

A failed read does not advance the cursor, so the next good run starts where the last good run stopped. After 4 failed runs in a row it posts one notice naming the source that failed.

## What it does not do

- It does not send conversions to ad platforms (see `meta-conversions.ts` and `google-offline-conversions.ts`) or change any campaign.
- It does not judge lead quality, look up the company, or post anything for bookings that did not come from an ad.
- It does not read the booking tool's notes, title or meeting links, or any answer except the company field when the personal-data switch is on.
