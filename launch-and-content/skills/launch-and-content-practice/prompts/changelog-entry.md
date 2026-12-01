# Weekly changelog entry

Use once a week, after the production release. The agent drafts one customer-facing changelog entry on a website draft and asks the owner to review it. Nothing goes live until the owner publishes.

## Inputs

- The changelog source in the site repository (for example `content/changelog/entries.json`) and the newest entry's list of covered releases.
- The product repository's release tags and the pull requests between the last covered tag and the newest one.
- The owner who approves entries.

## Steps

1. Find the cut: releases after the highest one the newest entry covers. None, or an open draft for the same releases: stop and post nothing.
2. Collect user-visible changes (features, speed-ups, notable fixes) with their pull request numbers.
3. Keep only what customers can use now. Leave out anything behind a closed rollout, an internal-only switch, an admin setting with no customer control, or a mobile build not yet in the stores. Unsure means left out, and listed as "left out, not confirmed live".
4. Write the entry for existing customers and admins:
   - Title: one sentence on the most important outcome for the customer.
   - Three or four items, strongest first, each an outcome in plain words; up to six one-line smaller items.
   - Links only to help articles that explain how to use the change, each checked to load.
   - No internal names, versions, commands, security or compliance details, and no absolute claims.
   - When copy names a button or setting, use the exact label from the shipped product.
5. Add a share image in the style of earlier entries, insert the entry at the top without reformatting older ones, run the site's checks, push the draft and open the preview at the new entry.
6. Send the owner one review card: the draft link, the headline and items, what was left out and why, and two buttons, Publish and Needs changes. On Publish, publish the draft and check the entry page, feed and sitemap are live. On Needs changes, revise the same draft.

Never publish without the owner's click, never edit a published entry, never send the review card twice for the same releases.
