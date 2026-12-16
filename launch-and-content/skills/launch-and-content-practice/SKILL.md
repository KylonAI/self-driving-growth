---
name: launch-and-content-practice
description: Run a team's launches and recurring content from one Launch Calendar. Sets up the calendar App, reminders on launch day and the three days before, a weekly reminder that keeps recurring posts (a feature post, an integration post) on the calendar, the X follow-up that replies with the launch's call to action 3 minutes after the post goes out (no automated likes or reposts) and writes the post link back, the numbers at 24 hours, 72 hours and 7 days (impressions, clicks, signups from X), a quote draft in each paid partner's own voice before a launch (drafts only, a person sends), and a quote graph of who quoted the launch post and how far each quote reached. Includes prompts for a weekly changelog entry and a pricing article drafted from official sources. Use when a team wants to plan launches in one place, follow up X posts the same way every time, or read what each launch brought.
---

# Launch and content

One calendar holds every planned post: platform, posting account, owner, hook, content, assets, CTA and landing page. Six Automations work from it. People decide what goes out and press Post; the Automations remind, follow up and count.

## What to install

1. The App: `../launch-calendar-template-source/` (Launch Calendar: launches, creators per launch, Launch Clicks). Create a custom App from it in the Room where launches are planned. The database starts empty.
2. The Automations in `code/automations/`, each saved as TypeScript with every `__PLACEHOLDER__` filled:
   - `launch-reminders.ts`: daily, the launches going out today and in the next 3 days with their copy, assets and link. See `references/reminders.md`.
   - `weekly-series-reminder.ts`: Mondays, makes sure each recurring series has a record this week and reminds its owner what is still open. See `references/reminders.md`.
   - `x-post-follow-up.ts`: every 10 minutes, the CTA reply 3 minutes after a Ready to post launch goes out on X, the post link written back, one card in the launch's thread. See `references/x-post-follow-up.md`.
   - `launch-numbers.ts`: hourly, Launch Clicks rows and checkpoint cards at 24 hours, 72 hours and 7 days. See `references/launch-numbers.md`.
   - `partner-quote-kit.ts`: every two hours, an angle and a quote draft on each paid partner's row that has none, one card per launch. See `references/partner-quote-kit.md`.
   - `quote-graph.ts`: hourly, who quoted the launch post, cumulative quote views and quotes of quotes at 1, 6, 24, 72 and 168 hours, partner numbers written back. See `references/quote-graph.md`.
3. The prompts in `prompts/` for work an agent does on request or on a schedule with a person reviewing: `changelog-entry.md`, `pricing-article.md`.
4. How a launch moves from idea to read-out, with the gates a person owns: `references/launch-stages.md`.

## Setting it up for a team

Ask one thing at a time and build nothing until the team says yes:
1. Which Room plans launches, and the team's planning time zone.
2. The posting accounts (company, founder, others) and which of them have an X API key the team can attach through a Connection. Without a key the follow-up and the numbers cannot run for that account; the reminders still work.
3. The call to action convention: link in the post or in the first reply, which domains are theirs (only those get UTM tags).
4. Product analytics for signups (PostHog in the template): host, project, a read-only key, the event that marks a signup and the one that marks activation, and the team's own email domains to leave out.
5. Recurring series, if any: name, owner, type, account.
6. If paid partners quote launches: the six quote angles the team uses (Angle 1 to Angle 6).
Then create the App and save each Automation with `DRY_RUN = true`. Before each dry run, ask the team first: say what it will read and about how long it will take. After it runs, show what it read and what it would have written or posted. Switch `DRY_RUN` off and schedule it only after the team approves.

## Rules the templates keep

- Nothing is posted unless a person set the launch to Ready to post; that status is the approval for the CTA reply. The reply is sent once: any reply of the account's own under the post counts as done, and a reply whose outcome is unclear (timeout, server error) is never sent again.
- No automated likes or reposts. X's automation rules do not allow automated likes, and its authenticity policy treats one operator using several accounts to engage with the same post as inflating it. People like and repost by hand.
- Partner quote drafts are drafts: a draft a person wrote is never replaced, prices and payment fields are never read, and the partner posts from their own account with the paid partnership label.
- The numbers Automation only reads X and analytics. A source that fails is retried next hour; after 6 hours the card goes out with the gap named, and a stored number is never blanked.
- Every Automation reads everything and writes nothing while `DRY_RUN` is true.
