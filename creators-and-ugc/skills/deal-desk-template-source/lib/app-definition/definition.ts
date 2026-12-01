import type { AppDefinition } from "@/lib/app-definition/types";

export const appDefinition: AppDefinition = {
  dataViewer: { mode: "required" },
  app: {
    id: "replace_with_real_kylon_app_id",
    name: "YouTube Deal Desk",
    description:
      "Tracks every YouTuber from candidate pool to outreach, quote, negotiation, monthly slot and published video. One record per YouTuber; each record has its own discussion thread in the room.",
    version: "1.0.0",
    baseUrl: "https://replace-with-real-kylon-app-url.invalid",
  },
  openapi: {
    paths: {
      "/api/creators/refresh-media": {
        post: {
          operationId: "refreshCreatorMedia",
          summary: "Read channels on YouTube and store avatar plus the latest six long videos",
          description:
            "The App fetches each channel's public page and video feed itself, then fills channel_id, avatar_url, recent_videos and videos_checked_on. Pass ids to refresh specific YouTubers (for example right after creating one). Without ids it works through YouTubers that were never looked up, up to limit per call; call again while remaining is above zero.",
          requestBody: {
            required: false,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    ids: { type: "array", items: { type: "string" }, description: "Creator record ids to refresh." },
                    only_missing: { type: "boolean", description: "Skip YouTubers already looked up. Defaults to true without ids, false with ids." },
                    limit: { type: "integer", minimum: 1, maximum: 60, description: "How many to process in this call. Default 24." },
                  },
                },
              },
            },
          },
          responses: {
            "200": {
              description: "What happened to each YouTuber, and how many are still waiting.",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      results: {
                        type: "array",
                        items: {
                          type: "object",
                          properties: {
                            id: { type: "string" },
                            name: { type: "string" },
                            ok: { type: "boolean" },
                            videos: { type: "integer" },
                            error: { type: "string" },
                          },
                        },
                      },
                      remaining: { type: "integer" },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
  entities: [
    {
      id: "creators",
      label: "YouTuber",
      pluralLabel: "YouTubers",
      description:
        "One YouTube creator we may sponsor. stage moves listed -> sent -> replied -> quoted -> won -> slot -> live; parked means revisit on reopen_on. Target price is median_views x $200 per 1,000 views; tier A is a quote up to 1.2x target, B up to 2.5x, C above. The Today page is the owner's inbox and holds two kinds of calls. (1) A reply: when a YouTuber writes back, open their thread bound to this record, fill thread_url, and record an email_received (or quote) activity with a one-line summary; the record then sets reply_pending and shows under Today with the room's status emoji as buttons, and the owner's pick writes stage, round_no and decision and clears reply_pending. After that, rename the thread to match the status. (2) A new candidate: create the record with stage listed and it gets outreach_call pending; fill category, subscribers, median_views, gate, check_status, content_note and channel_url, then call POST /api/creators/refresh-media for the avatar and covers, so the owner can judge from the card. The owner picks send or skip; for send, find the email and draft the first email, and record email_sent once it has gone out. The List page lists only YouTubers who have been emailed.",
      titleField: "name",
      table: "yt_creators",
      createdAtColumn: "created_at",
      updatedAtColumn: "updated_at",
      api: {
        get: "/api/creators/{creator_id}",
        list: "/api/creators",
        create: "/api/creators",
        update: "/api/creators/{creator_id}",
        delete: "/api/creators/{creator_id}",
      },
      fields: [
        { key: "name", label: "Channel", type: "text", required: true, width: 220 },
        { key: "channel_url", label: "Channel link", type: "url", width: 200 },
        {
          key: "stage",
          label: "Stage",
          type: "select",
          required: true,
          width: 130,
          description:
            "The App shows the same status the room uses in thread titles, derived from stage, round_no and decision: sent = ✉️ Waiting for reply; replied = ⏳ Waiting for their quote; quoted with round_no 0 = 📩 Quote in, our reply due; quoted with round_no above 0 = 🔨 Negotiating; won or slot = ✅ Deal confirmed; parked = ⏸️ Paused; decision drop = ⛔ Dropped (hidden from the roster). Keep the thread title emoji and these fields in step. listed: in the candidate pool, not contacted. sent: first email sent, waiting. replied: replied without a quote. quoted: gave a price. won: agreed, waiting for a month slot. slot: booked into a month. live: video published. parked: revisit later.",
          config: {
            options: [
              { id: "listed", label: "Candidate pool", color: "gray" },
              { id: "sent", label: "Contacted", color: "blue" },
              { id: "replied", label: "Replied, waiting for a quote", color: "cyan" },
              { id: "quoted", label: "Quoted", color: "amber" },
              { id: "won", label: "Agreed, not scheduled", color: "green" },
              { id: "slot", label: "This month's slots", color: "purple" },
              { id: "live", label: "Live", color: "indigo" },
              { id: "parked", label: "Revisit later", color: "rose" },
            ],
          },
        },
        {
          key: "gate",
          label: "Entry check",
          type: "select",
          width: 120,
          description: "Result of the content, audience and sample checks before outreach.",
          config: {
            options: [
              { id: "pass", label: "Passed three checks", color: "green" },
              { id: "maybe", label: "Maybe", color: "amber" },
              { id: "unscreened", label: "Not screened", color: "gray" },
            ],
          },
        },
        {
          key: "check_status",
          label: "Fake-views check",
          type: "select",
          width: 130,
          description:
            "Result of the fake-views check. full_pass: the full hourly check passed. basic_pass: only the free first screen passed. failed: flagged as bought views or likes; the App treats it as tier C. unchecked: not checked yet.",
          config: {
            options: [
              { id: "full_pass", label: "Full check passed", color: "green" },
              { id: "basic_pass", label: "Free pre-check only", color: "amber" },
              { id: "failed", label: "Failed fake-views check", color: "rose" },
              { id: "unchecked", label: "Not checked", color: "gray" },
            ],
          },
        },
        { key: "check_note", label: "Fake-views check note", type: "text", width: 220, description: "One sentence: what was checked and why it passed or failed." },
        { key: "thread_url", label: "Thread link", type: "url", width: 200, description: "Link to this YouTuber's own thread in the room. When empty the App opens the record discussion thread." },
        { key: "email", label: "Email", type: "email", width: 200, description: "Business contact email. Leave empty when none has been found." },
        { key: "replied_on", label: "Reply date", type: "date", width: 120, description: "Date of their first reply. Set automatically when an email_received, quote or agreed activity is recorded.", config: { include_time: false, date_format: "YYYY-MM-DD" } },
        { key: "avatar_url", label: "Avatar", type: "url", width: 160, description: "Channel avatar image URL. Filled by POST /api/creators/refresh-media." },
        { key: "channel_id", label: "Channel id", type: "text", width: 200, description: "YouTube channel id starting with UC. Filled by POST /api/creators/refresh-media." },
        { key: "recent_videos", label: "Latest 6 videos", type: "json", width: 240, sortable: false, description: "Snapshot of the latest six long videos when the channel was looked up: an array of {id, title, published (YYYY-MM-DD), views}. The cover is https://i.ytimg.com/vi/<id>/mqdefault.jpg. Do not write it by hand; call POST /api/creators/refresh-media with {\"ids\": [\"<creator id>\"]} after adding a YouTuber or changing channel_url, and the App reads YouTube itself." },
        { key: "videos_checked_on", label: "Videos checked on", type: "date", width: 120, description: "The date recent_videos and avatar_url were read from YouTube.", config: { include_time: false, date_format: "YYYY-MM-DD" } },
        { key: "content_note", label: "What the channel covers", type: "text", width: 260, description: "One or two sentences on what the channel covers and who watches it. Shown on the Today cards as the basis for a send or skip call." },
        {
          key: "outreach_call",
          label: "Send or skip",
          type: "select",
          width: 110,
          description:
            "Whether to send the first email. pending: waiting under Today for the owner's call; a record created with stage listed starts here. send: the owner said send; find the email, draft the first email, and record an email_sent activity when it goes out. skip: the owner said no; do not propose this channel again. Empty on records from before this field existed. To put an older candidate in front of the owner, set it to pending.",
          config: {
            options: [
              { id: "pending", label: "Waiting for you", color: "amber" },
              { id: "send", label: "Send", color: "green" },
              { id: "skip", label: "Skip", color: "gray" },
            ],
          },
        },
        { key: "outreach_called_on", label: "Send or skip decided on", type: "date", width: 120, description: "Set automatically when outreach_call becomes send or skip.", config: { include_time: false, date_format: "YYYY-MM-DD" } },
        { key: "reply_pending", label: "Reply waiting for a status", type: "checkbox", width: 120, description: "True while a reply waits under Today for the owner to pick a status. Set automatically when an email_received or quote activity dated within the last 7 days is recorded, or when an agent update moves stage from listed or sent to replied or quoted, fills replied_on for the first time, or fills thread_url for someone already emailed. Cleared when the owner picks a status. Set it to true by hand to put someone back in front of the owner." },
        { key: "reply_pending_on", label: "Reply waiting since", type: "date", width: 120, description: "The day reply_pending was set.", config: { include_time: false, date_format: "YYYY-MM-DD" } },
        { key: "category", label: "Category", type: "text", width: 120, description: "Content category, e.g. AI automation, AI tool reviews, Productivity, Sales and marketing, Business and founders, E-commerce, Development." },
        {
          key: "source_type",
          label: "Source",
          type: "select",
          width: 130,
          description: "How this creator entered the list.",
          config: {
            options: [
              { id: "comp", label: "Sponsored by a competitor", color: "rose" },
              { id: "adj", label: "Sponsored by an adjacent tool", color: "blue" },
              { id: "owner", label: "Business-owner channel", color: "green" },
              { id: "agency", label: "Submitted by an agency", color: "gray" },
              { id: "list", label: "From a list", color: "amber" },
              { id: "cover", label: "Covered us", color: "purple" },
              { id: "none", label: "No source", color: "gray" },
            ],
          },
        },
        { key: "source_detail", label: "Source detail", type: "text", width: 150, description: "Which competitor or tool sponsored them, or which list." },
        { key: "agency", label: "Agency", type: "text", width: 120, description: "Agency that represents or submitted this creator. Empty means direct." },
        { key: "subscribers", label: "Subscribers", type: "number", width: 110 },
        { key: "median_views", label: "Median views", type: "number", width: 110, description: "Median views of recent long videos." },
        { key: "views_measured_on", label: "Median views measured on", type: "date", width: 120, config: { include_time: false, date_format: "YYYY-MM-DD" } },
        { key: "quote_usd", label: "Their quote", type: "currency", width: 120, config: { currency: "USD" } },
        { key: "agreed_usd", label: "Agreed price", type: "currency", width: 120, config: { currency: "USD" } },
        { key: "rate_card", label: "Rate card", type: "text", width: 220 },
        { key: "round_no", label: "Negotiation round", type: "number", width: 100, description: "0 to 4. How many negotiation rounds have been sent. Round 1 counters at the CPM target (early-stage company, limited budget, one test video); round 2 meets halfway; round 3 accepts a 6 to 8 minute or longer integration shared with other products and counters again; round 4 asks the approver to decide the price." },
        { key: "next_step", label: "Next step", type: "text", width: 200 },
        { key: "next_due", label: "Next step date", type: "date", width: 120, config: { include_time: false, date_format: "YYYY-MM-DD" } },
        { key: "last_contacted", label: "Last contacted", type: "date", width: 120, config: { include_time: false, date_format: "YYYY-MM-DD" } },
        {
          key: "decision",
          label: "Decision",
          type: "select",
          width: 110,
          description: "The owner's Friday review decision.",
          config: {
            options: [
              { id: "must", label: "Must do", color: "green" },
              { id: "backup", label: "Backup", color: "amber" },
              { id: "drop", label: "Drop", color: "gray" },
            ],
          },
        },
        { key: "slot_month", label: "Slot month", type: "text", width: 110, description: "YYYY-MM of the monthly slot this creator is booked into." },
        {
          key: "slot_step",
          label: "Slot progress",
          type: "select",
          width: 120,
          config: {
            options: [
              { id: "contract", label: "Contract" },
              { id: "payment", label: "Payment" },
              { id: "brief", label: "Brief" },
              { id: "script", label: "Script" },
              { id: "live", label: "Live" },
              { id: "recap", label: "7-day recap" },
            ],
          },
        },
        { key: "reopen_on", label: "Reopen date", type: "date", width: 120, config: { include_time: false, date_format: "YYYY-MM-DD" } },
        { key: "video_url", label: "Video link", type: "url", width: 200 },
        { key: "published_on", label: "Published on", type: "date", width: 120, config: { include_time: false, date_format: "YYYY-MM-DD" } },
        { key: "real_views", label: "Actual views", type: "number", width: 110 },
        { key: "signups", label: "Sign-ups", type: "number", width: 100 },
        { key: "notes", label: "Notes", type: "text", width: 260 },
      ],
      relationships: [{ key: "activities", type: "has_many", entityId: "activities", foreignKey: "creator_id", label: "Follow-ups" }],
    },
    {
      id: "activities",
      label: "Follow-up",
      pluralLabel: "Follow-ups",
      description:
        "One thing that happened with a YouTuber: an email we sent, a reply, a quote, a counter-offer, a call or a note. Record one every time something happens, starting from the first email. Creating a record also updates the YouTuber: email_sent sets last_contacted and moves listed to sent; email_received sets replied_on and moves listed or sent to replied; quote sets quote_usd from amount_usd and moves to quoted; an email_received or quote dated within the last 7 days also sets reply_pending so the reply shows under Today; counter adds one to round_no and sets last_contacted; agreed sets agreed_usd from amount_usd and moves to won; call sets last_contacted; note changes nothing. Editing or deleting a record does not undo those changes. List one YouTuber's records with ?creator_id=<id>.",
      titleField: "summary",
      table: "yt_activities",
      createdAtColumn: "created_at",
      updatedAtColumn: "updated_at",
      recordIdParam: "activity_id",
      api: {
        get: "/api/activities/{activity_id}",
        list: "/api/activities",
        create: "/api/activities",
        update: "/api/activities/{activity_id}",
        delete: "/api/activities/{activity_id}",
      },
      listQueryParameters: [
        { name: "creator_id", schema: { type: "string" }, description: "Only records of this YouTuber." },
      ],
      fields: [
        {
          key: "creator_id",
          label: "YouTuber",
          type: "relation",
          required: true,
          width: 200,
          config: { relation_entity_id: "creators", relation_label_field: "name" },
        },
        {
          key: "kind",
          label: "Type",
          type: "select",
          required: true,
          width: 120,
          config: {
            options: [
              { id: "email_sent", label: "We emailed", color: "blue" },
              { id: "email_received", label: "They replied", color: "green" },
              { id: "quote", label: "Their quote", color: "amber" },
              { id: "counter", label: "Our counter-offer", color: "orange" },
              { id: "agreed", label: "Agreed", color: "green" },
              { id: "call", label: "Call", color: "cyan" },
              { id: "note", label: "Note", color: "gray" },
            ],
          },
        },
        { key: "happened_on", label: "Date", type: "date", required: true, width: 120, description: "YYYY-MM-DD. Defaults to today.", config: { include_time: false, date_format: "YYYY-MM-DD" } },
        { key: "summary", label: "Summary", type: "text", width: 360, description: "One or two sentences: what was said or decided." },
        { key: "amount_usd", label: "Amount", type: "currency", width: 110, description: "The price in this record, in USD. Use it for quote, counter and agreed.", config: { currency: "USD" } },
        { key: "author", label: "Recorded by", type: "text", width: 140, description: "Who recorded it. Defaults to the caller." },
      ],
      relationships: [{ key: "creator", type: "belongs_to", entityId: "creators", foreignKey: "creator_id", label: "YouTuber" }],
    },
  ],
};
