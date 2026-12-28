# Self-driving growth

Marketing and growth workflows that run by themselves, packaged so an agent can set them up for a team.

[![Watch the 40-second intro to Self-driving growth on YouTube](docs/intro.jpg)](https://www.youtube.com/watch?v=FNjnuA3VtfU)

Watch the [40-second intro on YouTube](https://www.youtube.com/watch?v=FNjnuA3VtfU).

See how it runs at Kylon: [kylon.io/use-cases/self-driving-growth](https://kylon.io/use-cases/self-driving-growth)

This is the growth layer we run at [Kylon](https://kylon.io/use-cases/self-driving-growth): planning and following up launches, finding and checking creators, watching competitors and trends, keeping search and AI answers healthy, sending conversions back to ad platforms, and reporting on all of it. Each folder is one module: the Skills an agent installs, Automation templates, prompts and a plain account of what has been tested and what has only been type checked. People stay in charge where it matters: agents draft and check, a person approves and sends.

It is written for growth teams setting this up for themselves and for agencies who run it for clients. Nothing here holds real customer data, ids or keys; every company, account and address in the docs is made up.

## The five steps

Every launch runs the same loop against a goal: **Signal**, then **Find**, then **Spread**, then **Amplify**, then **Convert**.

1. **Signal.** The radars show what is moving in your category; it becomes the next launch's hook and angle.
2. **Find.** An account map built from your seed accounts' follows on X shows which accounts your field already follows.
3. **Spread.** Each paid partner gets an angle of their own and a quote draft in their own voice. A person sends it; the partner posts it with the paid partnership label.
4. **Amplify.** A quote graph shows who quoted the launch post, how far each quote reached and who quoted the quotes.
5. **Convert.** Impressions, clicks and signups at 24 hours, 72 hours and 7 days, against the goal.

The [Growth engine](growth-engine/) module sets these up in order and posts one card a day that names the step holding the goal back.

## Modules

![Where each module works in the funnel: Launch and content, Creators and UGC and Radars get attention; Search and AI answers covers visits; Paid ads covers sign-up and attribution; Growth reporting measures. Activate, Sell and Pay, keep and grow are covered by the Self-driving CRM and the Self-driving business use cases.](docs/funnel.svg)

Seven modules: the growth engine, then six in funnel order. Activating, selling and keeping customers are covered by [KylonAI/self-driving-crm](https://github.com/KylonAI/self-driving-crm) and the use cases in [KylonAI/self-driving-business](https://github.com/KylonAI/self-driving-business).

| Module | What it does | Folder |
| --- | --- | --- |
| [Growth engine](growth-engine/) | The five steps as one loop: which template runs each step, the order to set them up in, and a daily card that walks Signal, Find, Spread, Amplify and Convert for the next launch and names the one next action. Reads only; posts one card a day. | [growth-engine](growth-engine/) |
| [Launch and content](launch-and-content/) | One calendar for every launch: reminders with the copy, assets and link for the next three days, recurring posts kept on the calendar, the X call-to-action reply 3 minutes after a post goes out, impressions, clicks and signups at 24 hours, 72 hours and 7 days, a quote draft in each paid partner's own voice (a person sends it), and a quote graph of who quoted the post and how far it went. | [launch-and-content](launch-and-content/) |
| [Creators and UGC](creators-and-ugc/) | One deal desk for paid creators: candidates judged on content and audience fit and ranked by reach on your own target list, an account map of who your seed accounts follow on X, a free fake-views pre-check, replies from the outreach mailbox logged on the desk and in each creator's thread, counter-offer rounds, and a weekday card of what needs a decision. Every email is a draft a person sends. | [creators-and-ugc](creators-and-ugc/) |
| [Radars](radars/) | Public-data radars that post only when something is new: a daily competitor digest across LinkedIn, TikTok, YouTube, X, Instagram and Reddit, X posts in your category that are starting to spread with ways to respond, and one message per new model release with first-party evidence. Read only on every platform. | [radars](radars/) |
| [Search and AI answers](search-and-ai-answers/) | New, changed and removed pages pushed to IndexNow daily; a morning site check that posts only when key pages, landing pages, redirects, sitemap or tracking break; and a competitor search plan (brand, alternatives, versus, pricing) for approval. | [search-and-ai-answers](search-and-ai-answers/) |
| [Paid ads](paid-ads/) | Signups, bookings and purchases sent back once each, skipping people without ad consent. Meta gets the hashed email, phone and user id, the fbc and fbp cookies and, for browser events, the IP address, user agent and page URL when analytics has them (Meta's API asks for these unhashed); Google Ads gets the click id and, if turned on, the hashed email. Also a daily check that the events arrive, a weekly attribution coverage report, and an alert when someone from an ad books a meeting. Never changes budgets or ads. | [paid-ads](paid-ads/) |
| [Growth reporting](growth-reporting/) | A daily card of signups, activations and paid conversions by channel, a Monday brief with the biggest movers and three next steps, and a watchdog that posts when an Automation fails, is paused or stops finishing on time. | [growth-reporting](growth-reporting/) |

Related: [KylonAI/self-driving-business](https://github.com/KylonAI/self-driving-business) (use cases such as the competitor radar, the SEO and AI search audit and the per-client ads report) and [KylonAI/self-driving-crm](https://github.com/KylonAI/self-driving-crm) (the CRM, booking and form intake these modules can write into).

## How to use a module

1. Read the module's README first. It says what the module does, what it needs connected, and what has and has not been tested.
2. Add the folders under its `skills/` as workspace skills in Kylon (or point your own agent, such as Claude Code or Codex, at them).
3. In the Room where the work should happen, ask the agent to set it up with that skill. It asks for your accounts and rules one at a time and builds nothing until you approve.

**Using Claude Code or Codex?** Install the Skills with one command:

```bash
npx skills add KylonAI/self-driving-growth
```

Your agent also needs a Kylon workspace to build in. If it isn't connected to one yet, tell it: "Read https://kylon.io/SKILL.md and connect me to Kylon."

## Bring Antigravity CLI (`agy`) or your own coding agent

Every workflow in this repository works with hosted Kylon agents and with local CLI agents you already run, including [Google Antigravity CLI (`agy`)](https://kylon.io/bring-your-own-agent/antigravity-cli), Claude Code, and Codex. Connect your local agent through `Invite your agent` to keep your local files and provider subscription on your machine while teammates @mention and approve its work in shared Kylon rooms. See the [Antigravity CLI setup docs](https://docs.kylon.io/agents/antigravity-cli), [Bring Your Own Agent](https://kylon.io/bring-your-own-agent), and [Kylon built-in tools](https://kylon.io/product/tools).

## Contributing

Issues and pull requests are welcome. Keep demo data made up (`example.com` style addresses, invented companies and handles) and never commit customer data, keys or workspace ids.

## License

[MIT](LICENSE)
