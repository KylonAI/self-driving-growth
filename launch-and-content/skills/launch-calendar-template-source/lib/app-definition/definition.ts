import type { AppDefinition } from "@/lib/app-definition/types";

export const appDefinition: AppDefinition = {
  "runtimeKind": "custom_app",
  "app": {
    "id": "replace_with_real_kylon_app_id",
    "name": "Launch Calendar",
    "description": "Plan what goes out on X, LinkedIn, YouTube, newsletter and existing-user email: one calendar of posts with their platform, content direction, posting account, owner and CTA, plus what each launch brought: signups at 24 hours, 72 hours and 7 days, landing page funnel, video, audience, feature adoption, paid and retention, and cost.",
    "version": "1.0.0",
    "baseUrl": "https://replace-with-real-kylon-app-url.invalid"
  },
  "dataViewer": {
    "mode": "required"
  },
  "entities": [
    {
      "id": "launches",
      "label": "Launch",
      "pluralLabel": "Launches",
      "description": "One planned or published post: when it goes out, on which platform and from which account, what it covers, and how it performed. Results fields record signups at 24 hours, 72 hours and 7 days, the landing page funnel, video watch-through, audience and follower gain, feature adoption, paid and retention, and cost; data_note says where each number came from and what is missing. Posts on other channels (YouTube, LinkedIn, newsletter, existing-user email) are their own rows with that platform, using views as reach, link_clicks and signups.",
      "titleField": "title",
      "table": "launches",
      "idColumn": "id",
      "createdAtColumn": "created_at",
      "updatedAtColumn": "updated_at",
      "fields": [
        {
          "key": "title",
          "column": "title",
          "label": "Launch",
          "type": "text",
          "required": true
        },
        {
          "key": "launch_date",
          "column": "launch_date",
          "label": "Post date",
          "type": "date",
          "config": {
            "date_format": "YYYY-MM-DD",
            "include_time": false
          }
        },
        {
          "key": "platform",
          "column": "platform",
          "label": "Platform",
          "type": "select",
          "required": true,
          "config": {
            "options": [
              {
                "id": "x",
                "color": "gray",
                "label": "X"
              },
              {
                "id": "linkedin",
                "color": "blue",
                "label": "LinkedIn"
              },
              {
                "id": "youtube",
                "color": "red",
                "label": "YouTube"
              },
              {
                "id": "newsletter",
                "color": "amber",
                "label": "Newsletter"
              },
              {
                "id": "email",
                "color": "green",
                "label": "Existing-user email"
              }
            ]
          }
        },
        {
          "key": "scale",
          "column": "scale",
          "label": "Launch size",
          "type": "select",
          "config": {
            "options": [
              {
                "id": "big",
                "color": "purple",
                "label": "Big launch"
              },
              {
                "id": "small",
                "color": "blue",
                "label": "Small launch"
              }
            ]
          }
        },
        {
          "key": "launch_type",
          "column": "launch_type",
          "label": "Content direction",
          "type": "select",
          "config": {
            "options": [
              {
                "id": "product",
                "color": "indigo",
                "label": "Product launch"
              },
              {
                "id": "feature",
                "color": "blue",
                "label": "Feature drop"
              },
              {
                "id": "integration",
                "color": "teal",
                "label": "Integration / joint launch"
              },
              {
                "id": "demo_video",
                "color": "rose",
                "label": "Demo video"
              },
              {
                "id": "tech_post",
                "color": "purple",
                "label": "Technical post / blog"
              },
              {
                "id": "creator",
                "color": "orange",
                "label": "Creator collab"
              },
              {
                "id": "event",
                "color": "amber",
                "label": "Event"
              },
              {
                "id": "funding",
                "color": "green",
                "label": "Funding"
              },
              {
                "id": "milestone",
                "color": "yellow",
                "label": "Milestone (revenue / users)"
              },
              {
                "id": "open_source",
                "color": "gray",
                "label": "Open source"
              },
              {
                "id": "free_offer",
                "color": "pink",
                "label": "Pricing / free promo"
              },
              {
                "id": "behind_scenes",
                "color": "brown",
                "label": "Behind the scenes / culture"
              },
              {
                "id": "customer_story",
                "color": "cyan",
                "label": "Customer story"
              },
              {
                "id": "teaser",
                "color": "violet",
                "label": "Teaser"
              }
            ]
          }
        },
        {
          "key": "account",
          "column": "account",
          "label": "Posting account",
          "type": "select",
          "config": {
            "options": [
              {
                "id": "brand",
                "color": "indigo",
                "label": "Company account"
              },
              {
                "id": "founder",
                "color": "blue",
                "label": "Founder account"
              },
              {
                "id": "creator",
                "color": "orange",
                "label": "Creator account"
              },
              {
                "id": "partner",
                "color": "teal",
                "label": "Partner account"
              }
            ]
          }
        },
        {
          "key": "content",
          "column": "content",
          "label": "Content",
          "type": "text"
        },
        {
          "key": "status",
          "column": "status",
          "label": "Status",
          "type": "select",
          "config": {
            "options": [
              {
                "id": "idea",
                "color": "gray",
                "label": "Idea"
              },
              {
                "id": "planned",
                "color": "blue",
                "label": "Planned"
              },
              {
                "id": "in_production",
                "color": "purple",
                "label": "In production"
              },
              {
                "id": "ready",
                "color": "amber",
                "label": "Ready to post"
              },
              {
                "id": "posted",
                "color": "green",
                "label": "Posted"
              },
              {
                "id": "dropped",
                "color": "red",
                "label": "Dropped"
              }
            ]
          }
        },
        {
          "key": "owner",
          "column": "owner",
          "label": "Owner",
          "type": "multi_user",
          "config": {
            "user_source": "workspace"
          }
        },
        {
          "key": "hook",
          "column": "hook",
          "label": "Hook / angle",
          "type": "text"
        },
        {
          "key": "cta",
          "column": "cta",
          "label": "CTA / conversion goal",
          "type": "text"
        },
        {
          "key": "assets",
          "column": "assets",
          "label": "Assets",
          "type": "text"
        },
        {
          "key": "post_url",
          "column": "post_url",
          "label": "Post link",
          "type": "url"
        },
        {
          "key": "views",
          "column": "views",
          "label": "Views",
          "type": "number"
        },
        {
          "key": "signups",
          "column": "signups",
          "label": "Signups",
          "type": "number"
        },
        {
          "key": "notes",
          "column": "notes",
          "label": "Notes",
          "type": "text"
        },
        {
          "key": "post_time",
          "column": "post_time",
          "label": "Post time",
          "type": "date",
          "config": {
            "include_time": true
          },
          "description": "Planned time the X post goes out. With status Ready to post, the X post follow-up Automation waits for the post on the posting account and replies with the CTA 3 minutes later."
        },
        {
          "key": "posted_at",
          "column": "posted_at",
          "label": "Posted at",
          "type": "date",
          "config": {
            "include_time": true
          },
          "description": "Exact time the post went out; the posting hour is read from here."
        },
        {
          "key": "angle",
          "column": "angle",
          "label": "Angle",
          "type": "select",
          "config": {
            "options": [
              {
                "id": "feature",
                "label": "Feature",
                "color": "blue"
              },
              {
                "id": "newsjack",
                "label": "Newsjack",
                "color": "amber"
              },
              {
                "id": "opinion",
                "label": "Opinion",
                "color": "purple"
              },
              {
                "id": "milestone",
                "label": "Milestone",
                "color": "green"
              }
            ]
          }
        },
        {
          "key": "link_placement",
          "column": "link_placement",
          "label": "Link placement",
          "type": "select",
          "config": {
            "options": [
              {
                "id": "in_post",
                "label": "In the post",
                "color": "blue"
              },
              {
                "id": "first_reply",
                "label": "First reply",
                "color": "teal"
              },
              {
                "id": "quote",
                "label": "In a quote or thread",
                "color": "purple"
              },
              {
                "id": "none",
                "label": "No link",
                "color": "gray"
              }
            ]
          }
        },
        {
          "key": "link_clicks",
          "column": "link_clicks",
          "label": "Link clicks",
          "type": "number",
          "description": "Clicks on our link: the link in the post or in our reply on X; clicks on other channels."
        },
        {
          "key": "signups_24h",
          "column": "signups_24h",
          "label": "Signups, 24h",
          "type": "number",
          "description": "Workspaces created from this launch within 24 hours of posting."
        },
        {
          "key": "signups_72h",
          "column": "signups_72h",
          "label": "Signups, 72h",
          "type": "number",
          "description": "Workspaces created from this launch within 72 hours of posting."
        },
        {
          "key": "signups_7d",
          "column": "signups_7d",
          "label": "Signups, 7 days",
          "type": "number",
          "description": "Workspaces created from this launch within 7 days of posting."
        },
        {
          "key": "window_overlap",
          "column": "window_overlap",
          "label": "Other launches in the window",
          "type": "text",
          "description": "Other launches that went out inside the 7-day window, so numbers are compared fairly."
        },
        {
          "key": "lp_url",
          "column": "lp_url",
          "label": "Landing page",
          "type": "url"
        },
        {
          "key": "lp_visitors",
          "column": "lp_visitors",
          "label": "LP visitors",
          "type": "number",
          "description": "Unique visitors to the landing page since posting, team excluded."
        },
        {
          "key": "lp_x_visitors",
          "column": "lp_x_visitors",
          "label": "LP visitors from X",
          "type": "number",
          "description": "Landing page visitors with utm_source=x or a t.co / x.com referrer."
        },
        {
          "key": "lp_start_clicks",
          "column": "lp_start_clicks",
          "label": "LP Start clicks",
          "type": "number",
          "description": "People who clicked Start / Open App on the landing page."
        },
        {
          "key": "lp_workspaces",
          "column": "lp_workspaces",
          "label": "LP workspaces created",
          "type": "number"
        },
        {
          "key": "lp_onboarded",
          "column": "lp_onboarded",
          "label": "LP onboarded",
          "type": "number"
        },
        {
          "key": "lp_baseline_daily",
          "column": "lp_baseline_daily",
          "label": "LP visitors per day, 7 days before",
          "type": "number",
          "description": "Daily average visitors in the 7 days before posting, for comparison. Empty when the page went live with the post."
        },
        {
          "key": "video_duration_s",
          "column": "video_duration_s",
          "label": "Video length (s)",
          "type": "number"
        },
        {
          "key": "video_views",
          "column": "video_views",
          "label": "Video views",
          "type": "number",
          "description": "X media view_count."
        },
        {
          "key": "video_starts",
          "column": "video_starts",
          "label": "Video starts (0%)",
          "type": "number"
        },
        {
          "key": "video_p25",
          "column": "video_p25",
          "label": "Watched 25%",
          "type": "number"
        },
        {
          "key": "video_p50",
          "column": "video_p50",
          "label": "Watched 50%",
          "type": "number"
        },
        {
          "key": "video_p75",
          "column": "video_p75",
          "label": "Watched 75%",
          "type": "number"
        },
        {
          "key": "video_p100",
          "column": "video_p100",
          "label": "Watched 100%",
          "type": "number"
        },
        {
          "key": "video_avg_watch_s",
          "column": "video_avg_watch_s",
          "label": "Avg watch time (s)",
          "type": "number",
          "description": "Total watch time divided by video starts (playback 0%), the same way X Analytics shows average watch time."
        },
        {
          "key": "target_market_pct",
          "column": "target_market_pct",
          "label": "Target-market share",
          "type": "percent",
          "description": "Share of viewers in target markets (stored as a fraction, 0.5 = 50%)."
        },
        {
          "key": "non_follower_pct",
          "column": "non_follower_pct",
          "label": "Non-follower share",
          "type": "percent",
          "description": "Share of impressions from people who do not follow the account (fraction)."
        },
        {
          "key": "real_engagement_pct",
          "column": "real_engagement_pct",
          "label": "Real engagement share",
          "type": "percent",
          "description": "Share of engagement from real, non-bot accounts (fraction)."
        },
        {
          "key": "followers_24h",
          "column": "followers_24h",
          "label": "New followers, 24h",
          "type": "number"
        },
        {
          "key": "adoption_feature",
          "column": "adoption_feature",
          "label": "Feature tracked",
          "type": "text",
          "description": "Feature or integration this launch promotes, for example a calendar or meeting-notes integration."
        },
        {
          "key": "adoption_new_ws_7d",
          "column": "adoption_new_ws_7d",
          "label": "New workspaces using it, 7d",
          "type": "number"
        },
        {
          "key": "adoption_existing_ws_7d",
          "column": "adoption_existing_ws_7d",
          "label": "Existing workspaces using it, 7d",
          "type": "number"
        },
        {
          "key": "adoption_retained",
          "column": "adoption_retained",
          "label": "Still using 7 days later",
          "type": "number"
        },
        {
          "key": "paid_users",
          "column": "paid_users",
          "label": "Paid users",
          "type": "number"
        },
        {
          "key": "first_month_revenue_usd",
          "column": "first_month_revenue_usd",
          "label": "First-month revenue",
          "type": "currency",
          "config": {
            "currency": "USD"
          }
        },
        {
          "key": "retained_d7",
          "column": "retained_d7",
          "label": "Signups active on day 7",
          "type": "number"
        },
        {
          "key": "boost_spend_usd",
          "column": "boost_spend_usd",
          "label": "Boost spend",
          "type": "currency",
          "config": {
            "currency": "USD"
          }
        },
        {
          "key": "creator_cost_usd",
          "column": "creator_cost_usd",
          "label": "Creator cost",
          "type": "currency",
          "config": {
            "currency": "USD"
          }
        },
        {
          "key": "paid_impressions",
          "column": "paid_impressions",
          "label": "Paid impressions",
          "type": "number"
        },
        {
          "key": "cpm_usd",
          "column": "cpm_usd",
          "label": "CPM",
          "type": "currency",
          "config": {
            "currency": "USD"
          }
        },
        {
          "key": "cost_per_signup_usd",
          "column": "cost_per_signup_usd",
          "label": "Cost per signup",
          "type": "currency",
          "config": {
            "currency": "USD"
          }
        },
        {
          "key": "cost_per_activation_usd",
          "column": "cost_per_activation_usd",
          "label": "Cost per activation",
          "type": "currency",
          "config": {
            "currency": "USD"
          }
        },
        {
          "key": "metrics_at",
          "column": "metrics_at",
          "label": "Numbers read at",
          "type": "date",
          "config": {
            "include_time": true
          }
        },
        {
          "key": "data_note",
          "column": "data_note",
          "label": "Data sources and gaps",
          "type": "text",
          "description": "Where each number came from, the counting rules, and what could not be read and whose access it needs."
        },
        {
          "key": "created_at",
          "column": "created_at",
          "label": "Created",
          "type": "date",
          "system": true,
          "config": {
            "include_time": true
          }
        },
        {
          "key": "updated_at",
          "column": "updated_at",
          "label": "Updated",
          "type": "date",
          "system": true,
          "config": {
            "include_time": true
          }
        }
      ],
      "relationships": [
        {
          "key": "creators",
          "type": "has_many",
          "entityId": "launch_creators",
          "foreignKey": "launch_id",
          "label": "Creators"
        },
        {
          "key": "clicks",
          "type": "has_many",
          "entityId": "launch_clicks",
          "foreignKey": "launch_id",
          "label": "Launch Clicks"
        }
      ],
      "api": {
        "list": "/api/launches",
        "get": "/api/launches/{launch_id}",
        "create": "/api/launches",
        "update": "/api/launches/{launch_id}",
        "delete": "/api/launches/{launch_id}"
      },
      "listQueryParameters": [
        {
          "name": "from",
          "schema": {
            "type": "string",
            "format": "date"
          },
          "description": "Only posts dated on or after this YYYY-MM-DD date."
        },
        {
          "name": "to",
          "schema": {
            "type": "string",
            "format": "date"
          },
          "description": "Only posts dated on or before this YYYY-MM-DD date."
        },
        {
          "name": "platform",
          "schema": {
            "type": "string",
            "enum": [
              "x",
              "linkedin",
              "youtube",
              "newsletter",
              "email"
            ]
          },
          "description": "Only posts on this platform: x, linkedin, youtube, newsletter or email."
        },
        {
          "name": "unscheduled",
          "schema": {
            "type": "boolean"
          },
          "description": "true returns only posts that have no post date yet."
        }
      ]
    },
    {
      "id": "launch_creators",
      "label": "Launch creator",
      "pluralLabel": "Launch creators",
      "description": "One creator in one launch: whether they are in, what they post (QT, original, comment, like), which brief angle, their role and batch, the agreed price, post link and results. Payee details are kept outside this App.",
      "titleField": "creator",
      "table": "launch_creators",
      "idColumn": "id",
      "createdAtColumn": "created_at",
      "updatedAtColumn": "updated_at",
      "fields": [
        {
          "key": "creator",
          "column": "creator",
          "label": "Creator",
          "type": "text",
          "required": true
        },
        {
          "key": "launch_id",
          "column": "launch_id",
          "label": "Launch",
          "type": "text",
          "required": true
        },
        {
          "key": "pool",
          "column": "pool",
          "label": "List",
          "type": "select",
          "config": {
            "options": [
              {
                "id": "core_list",
                "label": "Worked with before",
                "color": "gray"
              },
              {
                "id": "new_sign",
                "label": "New",
                "color": "blue"
              },
              {
                "id": "expand",
                "label": "Expansion",
                "color": "purple"
              }
            ]
          }
        },
        {
          "key": "status",
          "column": "status",
          "label": "Status",
          "type": "select",
          "config": {
            "options": [
              {
                "id": "candidate",
                "color": "gray",
                "label": "Candidate"
              },
              {
                "id": "to_contact",
                "color": "orange",
                "label": "To contact"
              },
              {
                "id": "contacted",
                "color": "yellow",
                "label": "Messaged, waiting"
              },
              {
                "id": "negotiating",
                "color": "amber",
                "label": "Negotiating"
              },
              {
                "id": "confirmed",
                "color": "blue",
                "label": "Confirmed"
              },
              {
                "id": "briefed",
                "color": "purple",
                "label": "Brief sent"
              },
              {
                "id": "draft_review",
                "color": "indigo",
                "label": "Draft in review"
              },
              {
                "id": "scheduled",
                "color": "cyan",
                "label": "Scheduled"
              },
              {
                "id": "published",
                "color": "green",
                "label": "Posted"
              },
              {
                "id": "dropped",
                "color": "red",
                "label": "Not working together"
              }
            ]
          }
        },
        {
          "key": "role",
          "column": "role",
          "label": "Role",
          "type": "select",
          "config": {
            "options": [
              {
                "id": "igniter",
                "color": "rose",
                "label": "Igniter"
              },
              {
                "id": "target",
                "color": "purple",
                "label": "On target list"
              },
              {
                "id": "main",
                "color": "blue",
                "label": "Main reach"
              },
              {
                "id": "long_tail",
                "color": "gray",
                "label": "Long tail"
              }
            ]
          }
        },
        {
          "key": "interaction",
          "column": "interaction",
          "label": "Interaction",
          "type": "select",
          "config": {
            "options": [
              {
                "id": "qt_plus",
                "label": "QT + comment + like",
                "color": "indigo"
              },
              {
                "id": "qt",
                "color": "blue",
                "label": "QT"
              },
              {
                "id": "original",
                "color": "green",
                "label": "Original post"
              },
              {
                "id": "rt",
                "color": "gray",
                "label": "RT"
              },
              {
                "id": "reply",
                "color": "amber",
                "label": "Reply"
              }
            ]
          }
        },
        {
          "key": "qt_angle",
          "column": "qt_angle",
          "label": "QT angle",
          "type": "select",
          "config": {
            "options": [
              {
                "id": "angle_1",
                "color": "blue",
                "label": "Angle 1"
              },
              {
                "id": "angle_2",
                "color": "cyan",
                "label": "Angle 2"
              },
              {
                "id": "angle_3",
                "color": "green",
                "label": "Angle 3"
              },
              {
                "id": "angle_4",
                "color": "amber",
                "label": "Angle 4"
              },
              {
                "id": "angle_5",
                "color": "rose",
                "label": "Angle 5"
              },
              {
                "id": "angle_6",
                "color": "purple",
                "label": "Angle 6"
              }
            ]
          },
          "description": "Which angle from the launch brief this creator takes. Rename the options to the angles of each launch."
        },
        {
          "key": "batch",
          "column": "batch",
          "label": "Wave",
          "type": "select",
          "config": {
            "options": [
              {
                "id": "wave1",
                "color": "rose",
                "label": "Wave 1"
              },
              {
                "id": "wave2",
                "color": "amber",
                "label": "Wave 2"
              },
              {
                "id": "wave3",
                "color": "blue",
                "label": "Wave 3"
              }
            ]
          }
        },
        {
          "key": "planned_at",
          "column": "planned_at",
          "label": "Planned at",
          "type": "date",
          "config": {
            "include_time": true
          }
        },
        {
          "key": "draft",
          "column": "draft",
          "label": "Post draft",
          "type": "text"
        },
        {
          "key": "published_at",
          "column": "published_at",
          "label": "Posted at",
          "type": "date",
          "config": {
            "include_time": true
          }
        },
        {
          "key": "post_url",
          "column": "post_url",
          "label": "Post link",
          "type": "url"
        },
        {
          "key": "expected_views",
          "column": "expected_views",
          "label": "Expected views",
          "type": "number"
        },
        {
          "key": "views",
          "column": "views",
          "label": "Views",
          "type": "number"
        },
        {
          "key": "likes",
          "column": "likes",
          "label": "Likes",
          "type": "number"
        },
        {
          "key": "comments",
          "column": "comments",
          "label": "Comments",
          "type": "number"
        },
        {
          "key": "metrics_at",
          "column": "metrics_at",
          "label": "Numbers read on",
          "type": "date",
          "config": {
            "date_format": "YYYY-MM-DD",
            "include_time": false
          }
        },
        {
          "key": "via",
          "column": "via",
          "label": "Via",
          "type": "select",
          "config": {
            "options": [
              {
                "id": "direct",
                "color": "green",
                "label": "Direct"
              },
              {
                "id": "manager",
                "color": "amber",
                "label": "Manager"
              },
              {
                "id": "other_agency",
                "color": "gray",
                "label": "Other agency"
              }
            ]
          }
        },
        {
          "key": "deal",
          "column": "deal",
          "label": "Deal",
          "type": "select",
          "config": {
            "options": [
              {
                "id": "package",
                "color": "green",
                "label": "From a package"
              },
              {
                "id": "per_post",
                "color": "blue",
                "label": "Per post"
              },
              {
                "id": "monthly",
                "color": "purple",
                "label": "Monthly package"
              },
              {
                "id": "free",
                "color": "gray",
                "label": "Unpaid"
              }
            ]
          }
        },
        {
          "key": "price_terms",
          "column": "price_terms",
          "label": "Price terms",
          "type": "text"
        },
        {
          "key": "cost_usd",
          "column": "cost_usd",
          "label": "Cost (USD)",
          "type": "currency",
          "config": {
            "currency": "USD"
          }
        },
        {
          "key": "payment_method",
          "column": "payment_method",
          "label": "Payment method",
          "type": "select",
          "config": {
            "options": [
              {
                "id": "bank_transfer",
                "color": "cyan",
                "label": "Bank transfer"
              },
              {
                "id": "stripe",
                "color": "purple",
                "label": "Stripe"
              },
              {
                "id": "paypal",
                "color": "blue",
                "label": "PayPal"
              },
              {
                "id": "via_agency",
                "color": "amber",
                "label": "Through an agency"
              },
              {
                "id": "prepaid",
                "color": "gray",
                "label": "Prepaid (package)"
              }
            ]
          }
        },
        {
          "key": "payment_status",
          "column": "payment_status",
          "label": "Payment status",
          "type": "select",
          "config": {
            "options": [
              {
                "id": "not_needed",
                "color": "gray",
                "label": "Nothing due"
              },
              {
                "id": "unpaid",
                "color": "orange",
                "label": "Unpaid"
              },
              {
                "id": "deposit_paid",
                "color": "amber",
                "label": "50% paid"
              },
              {
                "id": "paid",
                "color": "green",
                "label": "Paid"
              },
              {
                "id": "stuck",
                "color": "red",
                "label": "Stuck"
              }
            ]
          }
        },
        {
          "key": "payment_link",
          "column": "payment_link",
          "label": "Payment record",
          "type": "url"
        },
        {
          "key": "profile_url",
          "column": "profile_url",
          "label": "X profile",
          "type": "url"
        },
        {
          "key": "cm_link",
          "column": "cm_link",
          "label": "Creator record",
          "type": "url"
        },
        {
          "key": "owner",
          "column": "owner",
          "label": "Owner",
          "type": "user",
          "config": {
            "user_source": "workspace"
          }
        },
        {
          "key": "notes",
          "column": "notes",
          "label": "Notes",
          "type": "text"
        },
        {
          "key": "target_list_followers",
          "column": "target_list_followers",
          "label": "Target-list followers",
          "description": "How many names on your own target list follow this creator. Keep the list in your workspace, not in this template.",
          "type": "number"
        },
        {
          "key": "data_review",
          "column": "data_review",
          "label": "Data check",
          "type": "select",
          "config": {
            "options": [
              {
                "id": "ok",
                "color": "green",
                "label": "Pass"
              },
              {
                "id": "watch",
                "color": "amber",
                "label": "Watch"
              },
              {
                "id": "fail",
                "color": "red",
                "label": "Not advised"
              },
              {
                "id": "unchecked",
                "color": "gray",
                "label": "Not checked"
              }
            ]
          }
        },
        {
          "key": "review_note",
          "column": "review_note",
          "label": "Check notes",
          "type": "text"
        },
        {
          "key": "history",
          "column": "history",
          "label": "History",
          "type": "text"
        },
        {
          "key": "outreach_update",
          "column": "outreach_update",
          "label": "Latest update",
          "type": "text"
        },
        {
          "key": "last_touch_at",
          "column": "last_touch_at",
          "label": "Last contact",
          "type": "date",
          "config": {
            "include_time": true
          }
        },
        {
          "key": "tracking_link",
          "column": "tracking_link",
          "label": "Tracked link",
          "type": "url",
          "description": "This creator's own tracked link (UTM or short link) for this launch."
        },
        {
          "key": "link_clicks",
          "column": "link_clicks",
          "label": "Link clicks",
          "type": "number"
        },
        {
          "key": "signups",
          "column": "signups",
          "label": "Signups",
          "type": "number",
          "description": "Workspaces created from this creator's tracked link."
        },
        {
          "key": "self_initiated",
          "column": "self_initiated",
          "label": "Self-initiated",
          "type": "checkbox",
          "description": "Posted on their own: not arranged and not paid."
        },
        {
          "key": "created_at",
          "column": "created_at",
          "label": "Created",
          "type": "date",
          "system": true,
          "config": {
            "include_time": true
          }
        },
        {
          "key": "updated_at",
          "column": "updated_at",
          "label": "Updated",
          "type": "date",
          "system": true,
          "config": {
            "include_time": true
          }
        }
      ],
      "relationships": [
        {
          "key": "launch",
          "type": "belongs_to",
          "entityId": "launches",
          "foreignKey": "launch_id",
          "label": "Launch"
        }
      ],
      "api": {
        "list": "/api/launch-creators",
        "get": "/api/launch-creators/{creator_id}",
        "create": "/api/launch-creators",
        "update": "/api/launch-creators/{creator_id}",
        "delete": "/api/launch-creators/{creator_id}"
      },
      "listQueryParameters": [
        {
          "name": "launch_id",
          "schema": {
            "type": "string"
          },
          "description": "Only creators in this launch. Use the launch record id."
        }
      ]
    },
    {
      "id": "launch_clicks",
      "label": "Launch Clicks",
      "pluralLabel": "Launch Clicks",
      "description": "Numbers for one published X launch post: impressions (organic and paid), profile clicks, link clicks on the post and on the own reply carrying our link, signups and workspaces from X traffic. One row per post, linked to its launch. The hourly Launch numbers Automation creates the row when a launch is marked Posted and refreshes it 24 hours, 72 hours and 7 days after posting.",
      "titleField": "name",
      "table": "launch_clicks",
      "idColumn": "id",
      "createdAtColumn": "created_at",
      "updatedAtColumn": "updated_at",
      "fields": [
        {
          "key": "name",
          "column": "name",
          "label": "Launch",
          "type": "text",
          "required": true
        },
        {
          "key": "launch_id",
          "column": "launch_id",
          "label": "Launch record",
          "type": "text",
          "description": "Launch Calendar record this post belongs to."
        },
        {
          "key": "launch_date",
          "column": "launch_date",
          "label": "Date",
          "type": "date"
        },
        {
          "key": "account",
          "column": "account",
          "label": "Posted by",
          "type": "select",
          "config": {
            "options": [
              {
                "id": "brand",
                "label": "Company account"
              },
              {
                "id": "founder",
                "label": "Founder account"
              }
            ]
          }
        },
        {
          "key": "post_url",
          "column": "post_url",
          "label": "Post",
          "type": "url"
        },
        {
          "key": "impressions",
          "column": "impressions",
          "label": "Impressions",
          "type": "number"
        },
        {
          "key": "organic_impressions",
          "column": "organic_impressions",
          "label": "Organic impressions",
          "type": "number"
        },
        {
          "key": "promoted_impressions",
          "column": "promoted_impressions",
          "label": "Paid impressions",
          "type": "number"
        },
        {
          "key": "profile_clicks",
          "column": "profile_clicks",
          "label": "Profile clicks (poster's profile)",
          "type": "number"
        },
        {
          "key": "profile_ctr",
          "column": "profile_ctr",
          "label": "Profile CTR %",
          "type": "number"
        },
        {
          "key": "link_clicks",
          "column": "link_clicks",
          "label": "Post link clicks",
          "type": "number"
        },
        {
          "key": "link_ctr",
          "column": "link_ctr",
          "label": "Post link CTR %",
          "type": "number"
        },
        {
          "key": "reply_url",
          "column": "reply_url",
          "label": "Reply with link",
          "type": "url"
        },
        {
          "key": "reply_impressions",
          "column": "reply_impressions",
          "label": "Reply impressions",
          "type": "number"
        },
        {
          "key": "reply_link_clicks",
          "column": "reply_link_clicks",
          "label": "Reply link clicks",
          "type": "number"
        },
        {
          "key": "reply_link_ctr",
          "column": "reply_link_ctr",
          "label": "Reply link CTR %",
          "type": "number"
        },
        {
          "key": "boosted",
          "column": "boosted",
          "label": "Boosted",
          "type": "checkbox"
        },
        {
          "key": "x_signups",
          "column": "x_signups",
          "label": "X signups (all X traffic)",
          "type": "number"
        },
        {
          "key": "reply_link_signups",
          "column": "reply_link_signups",
          "label": "Reply link signups",
          "type": "number"
        },
        {
          "key": "reply_link_workspaces",
          "column": "reply_link_workspaces",
          "label": "Reply link workspaces",
          "type": "number"
        },
        {
          "key": "x_home_signups",
          "column": "x_home_signups",
          "label": "X to home page signups",
          "type": "number"
        },
        {
          "key": "activated_signups",
          "column": "activated_signups",
          "label": "X signups who sent a message",
          "type": "number"
        },
        {
          "key": "signups_until",
          "column": "signups_until",
          "label": "Signups counted until",
          "type": "date",
          "config": {
            "include_time": true
          }
        },
        {
          "key": "signup_detail",
          "column": "signup_detail",
          "label": "Signup detail",
          "type": "url"
        },
        {
          "key": "read_at",
          "column": "read_at",
          "label": "Read at",
          "type": "date",
          "config": {
            "include_time": true
          }
        },
        {
          "key": "note",
          "column": "note",
          "label": "Note",
          "type": "text"
        },
        {
          "key": "created_at",
          "column": "created_at",
          "label": "Created",
          "type": "date",
          "system": true,
          "config": {
            "include_time": true
          }
        },
        {
          "key": "updated_at",
          "column": "updated_at",
          "label": "Updated",
          "type": "date",
          "system": true,
          "config": {
            "include_time": true
          }
        }
      ],
      "relationships": [
        {
          "key": "launch",
          "type": "belongs_to",
          "entityId": "launches",
          "foreignKey": "launch_id",
          "label": "Launch"
        }
      ]
    }
  ],
  "openapi": {
    "paths": {
      "/api/launches/{launch_id}/clicks": {
        "get": {
          "operationId": "getLaunchClicks",
          "summary": "Get this launch's Launch Clicks numbers",
          "description": "Read-only. Returns this launch's Launch Clicks row (impressions, clicks and signups) from this App's launch_clicks table, matched by launch record or by the launch's X post link. status is matched, no_post_url, not_found or unavailable.",
          "parameters": [
            {
              "name": "launch_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string"
              }
            }
          ],
          "responses": {
            "200": {
              "description": "status plus clicks when matched."
            },
            "404": {
              "description": "Launch not found."
            }
          }
        }
      },
      "/api/launch-creators/batch": {
        "post": {
          "operationId": "createLaunchCreatorsBatch",
          "summary": "Add many creators to launches at once",
          "description": "Creates up to 500 launch_creators rows in one atomic insert: either every row lands or none does. Each record is keyed by launch_creators field id and needs creator and launch_id (a launch record id); status defaults to candidate. Select fields take option ids. Use this to import a creator list for one launch. Not idempotent: posting the same list twice creates duplicates.",
          "requestBody": {
            "required": true,
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "required": [
                    "records"
                  ],
                  "properties": {
                    "records": {
                      "type": "array",
                      "minItems": 1,
                      "maxItems": 500,
                      "items": {
                        "type": "object",
                        "additionalProperties": true
                      }
                    }
                  }
                }
              }
            }
          },
          "responses": {
            "201": {
              "description": "Created rows: created_count and records."
            },
            "400": {
              "description": "Invalid field value, unknown launch_id, or bad records array. Nothing was written."
            }
          }
        }
      }
    }
  }
};
