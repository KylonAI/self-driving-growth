# Daily creator discovery

Run once a day as an Automation's instructions, or on request. Read `references/fit-and-sourcing.md` first.

1. Build today's candidate list from the sources in that reference, rotating through them so each day looks somewhere new. Use public data only.
2. Remove anyone already on the desk (match channel id, handle, name without spaces or punctuation, and email) and anyone marked skip before.
3. Apply the gates in order and write the reason for every creator who stops. Keep at most the number the owner can judge in one sitting (for example 5 to 10 a day).
4. For each one that passes: create the desk record with stage `listed`, category, source, subscribers, median views of settled videos with the date measured, `content_note` (the one line), the channel link; call `POST /api/creators/refresh-media` for the avatar and covers. The free pre-check Automation fills `check_status` within the hour.
5. Post one short line in the Room: how many were found, by source, and that they are waiting under Today. Do not mention anyone and do not contact any creator.
