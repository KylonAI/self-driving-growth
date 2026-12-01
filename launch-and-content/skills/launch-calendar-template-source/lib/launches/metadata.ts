import type { DataField } from "@/components/ui/data-types";
import { appDefinition } from "@/lib/app-definition/definition";
import type { SelectOption } from "@/lib/app-definition/types";

export const launchEntityId = "launches";

const launchEntity = appDefinition.entities.find((entity) => entity.id === launchEntityId);
if (!launchEntity) throw new Error("The launches entity is missing from the App definition.");

export const launchDefinitionFields = launchEntity.fields;

function optionsFor(key: string): SelectOption[] {
  const field = launchDefinitionFields.find((item) => item.key === key);
  return field?.config?.options ?? [];
}

export const platformOptions = optionsFor("platform");
export const scaleOptions = optionsFor("scale");
export const directionOptions = optionsFor("launch_type");
export const accountOptions = optionsFor("account");
export const statusOptions = optionsFor("status");

export const platformIds = platformOptions.map((option) => option.id);
export const scaleIds = scaleOptions.map((option) => option.id);
export const directionIds = directionOptions.map((option) => option.id);
export const accountIds = accountOptions.map((option) => option.id);
export const statusIds = statusOptions.map((option) => option.id);

export function optionLabel(options: SelectOption[], id: string | null | undefined) {
  if (!id) return null;
  return options.find((option) => option.id === id)?.label ?? id;
}

/** Planning fields every launch has; everything after these is a result field. */
export const launchCoreFieldKeys = [
  "title",
  "launch_date",
  "platform",
  "scale",
  "launch_type",
  "account",
  "content",
  "status",
  "owner",
  "hook",
  "cta",
  "assets",
  "post_url",
  "views",
  "signups",
  "notes",
] as const;

const coreKeys = new Set<string>(launchCoreFieldKeys);

/** Result fields, stored as their own columns on launches. */
export const launchResultFields = launchDefinitionFields.filter(
  (field) => !field.system && !coreKeys.has(field.key),
);

/** Result sections on the launch page, in display order. */
export const launchResultSections: { title: string; keys: string[] }[] = [
  { title: "Content and distribution", keys: ["post_time", "posted_at", "angle", "link_placement", "link_clicks"] },
  { title: "Signup windows", keys: ["signups_24h", "signups_72h", "signups_7d", "window_overlap"] },
  {
    title: "Landing page funnel",
    keys: ["lp_url", "lp_visitors", "lp_x_visitors", "lp_start_clicks", "lp_workspaces", "lp_onboarded", "lp_baseline_daily"],
  },
  {
    title: "Video",
    keys: ["video_duration_s", "video_views", "video_starts", "video_p25", "video_p50", "video_p75", "video_p100", "video_avg_watch_s"],
  },
  { title: "Audience and followers", keys: ["target_market_pct", "non_follower_pct", "real_engagement_pct", "followers_24h"] },
  { title: "Feature adoption", keys: ["adoption_feature", "adoption_new_ws_7d", "adoption_existing_ws_7d", "adoption_retained"] },
  { title: "Paid and retention", keys: ["paid_users", "first_month_revenue_usd", "retained_d7"] },
  {
    title: "Cost",
    keys: ["boost_spend_usd", "creator_cost_usd", "paid_impressions", "cpm_usd", "cost_per_signup_usd", "cost_per_activation_usd"],
  },
  { title: "Data", keys: ["metrics_at", "data_note"] },
];

function toDataField(field: (typeof launchDefinitionFields)[number]): DataField {
  return {
    key: field.key,
    label: field.label,
    type: field.type,
    config: field.config,
    editable: true,
  };
}

/** Planning fields the detail page shows and edits, in display order. */
export const launchDetailFields: DataField[] = launchDefinitionFields
  .filter((field) => !field.system && field.key !== "title" && coreKeys.has(field.key))
  .map(toDataField);

const resultByKey = new Map(launchResultFields.map((field) => [field.key, field]));

export const launchResultSectionFields = launchResultSections.map((section) => ({
  title: section.title,
  fields: section.keys.map((key) => {
    const field = resultByKey.get(key);
    if (!field) throw new Error(`launches is missing result field ${key}`);
    return toDataField(field);
  }),
}));

{
  const sectioned = new Set(launchResultSections.flatMap((section) => section.keys));
  const missing = launchResultFields.filter((field) => !sectioned.has(field.key)).map((field) => field.key);
  if (missing.length) throw new Error(`Result fields without a section: ${missing.join(", ")}`);
}
