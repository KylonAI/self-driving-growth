# Channel checks: free first, paid only before a price

Views can be bought; likes and the shape of views over time are harder to fake. Check cheaply first and spend on the hourly curve only when a price talk is next.

## Free pre-check (`code/automations/channel-precheck.ts`)

On the latest 10 settled long videos (published 48 hours or more ago):
- **Views per like.** 50 to 100 views per like is normal. Above 100 looks like bought views and stops the talk (veto). Below 50 is unusual but not a veto. Hidden likes are a doubt, not a veto.
- **Smooth views.** Three or more uploads within 2% of each other, or likes that do not move with views, look like a views package.
- **Reach.** Subscribers and median views are references only, never a veto.

Result on the desk record: `check_status` = `basic_pass` (clean or with doubts, explained in `check_note`), `failed` (looks bought) or stays `unchecked` (too few settled videos). The desk never puts a `failed` creator in tier A or B, whatever the price.

## Paid check, before agreeing a price

Use a paid analytics tool that shows views per hour after publishing for each of the latest 10 videos. A natural curve rises fast in the first day and flattens. Steps, flat plateaus, or late spikes far above the channel's normal pattern point to bought views. Run it only for creators you are about to price, and reuse a finished check instead of running it again. Write the result to `check_status` = `full_pass` or `failed` with one line in `check_note`.
