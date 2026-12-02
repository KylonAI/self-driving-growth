# Finding creators who fit

Size is reach, not fit. Judge content and audience first, then size, fake views and price.

## Gates, in this order

Stop at the first gate a creator fails and write the reason on their desk record.

1. **Content.** Of the latest 10 long videos (3 minutes or more), more than half demo, review or compare specific tools, or show how the creator runs a business or team with tools. Career advice, industry commentary, life vlogs, course lists and AI-generated faceless videos do not count.
2. **Audience.** Owners, operators, agencies and team leads who try what they watch. Evidence, strongest first: software sponsors in the descriptions, comments that mention "my team", "my business" or "my clients", what their course or community says it teaches and to whom. Pure developers, students and side-hustle beginners do not count. If you cannot tell, say so.
3. **Sample.** Fewer than 10 long videos: out.
4. **One line.** Write "shows <tools>; watched by <who>, because <evidence>". If you cannot write it, do not contact them.
5. **Then** size (subscribers and median views of settled videos), the fake-views check (`references/channel-checks.md`) and price (`references/negotiation.md`).

On X, or when you have follow data for another platform, add reach on your list: how many accounts on your own target list follow the candidate (`references/list-reach.md`). Use it to rank creators who pass the gates, not to replace them.

Also before any outreach: audience language and region match the campaign; no direct competitor sponsorships in the last few months; no adult, sexual or overtly political content; an agency or manager listed on the channel means you contact the agency.

## Where to look (one candidate list, then the gates)

- **Competitors' sponsored videos:** channels a competitor or adjacent tool already paid. They take money and their audience buys software.
- **Fields:** the desk's categories: AI automation, AI tool reviews, Productivity, Sales and marketing, Business and founders, E-commerce, Development (edit `CATEGORIES` in `lib/creators/logic.ts` to change them). Search each field's tool names and jobs, not generic words, and file every creator under one of these categories so the desk's filters find them.
- **Lookalikes:** "similar channels" of creators who already worked well.
- **Communities:** creators who run a paid community or course for operators.
- **Business podcasts** with video on YouTube.

Every candidate that passes goes onto the desk with stage `listed` and its category, source, subscribers, median views, the one line in `content_note`, and the channel link; then `POST /api/creators/refresh-media` for the avatar and latest covers. The owner decides send or skip under Today. Never contact anyone before that call.
