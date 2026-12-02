import type { DataColumn } from "@/components/ui/data-types";
import { appDefinition } from "@/lib/app-definition/definition";
import type { ManifestField, SelectOption } from "@/lib/app-definition/types";
import type { LaunchCreator } from "@/lib/launch-creators/types";

export const launchCreatorEntityId = "launch_creators";

const entity = appDefinition.entities.find((item) => item.id === launchCreatorEntityId);
if (!entity) throw new Error("The launch_creators entity is missing from the App definition.");

/** Business fields a person or agent can write, in definition order. */
export const launchCreatorFields: ManifestField[] = entity.fields.filter((field) => !field.system);

export function launchCreatorOptions(key: string): SelectOption[] {
  return launchCreatorFields.find((field) => field.key === key)?.config?.options ?? [];
}

/** Columns the per-launch table shows, in order. launch_id is implied by the page. */
const tableColumnKeys = [
  "creator",
  "status",
  "outreach_update",
  "last_touch_at",
  "target_list_followers",
  "data_review",
  "review_note",
  "history",
  "role",
  "interaction",
  "qt_angle",
  "batch",
  "planned_at",
  "price_terms",
  "cost_usd",
  "expected_views",
  "post_url",
  "views",
  "likes",
  "comments",
  "tracking_link",
  "link_clicks",
  "signups",
  "self_initiated",
  "via",
  "deal",
  "payment_method",
  "payment_status",
  "payment_link",
  "pool",
  "draft",
  "notes",
  "owner",
  "profile_url",
  "cm_link",
];

const columnWidths: Record<string, number> = {
  creator: 170,
  price_terms: 240,
  draft: 240,
  notes: 300,
  qt_angle: 220,
  outreach_update: 280,
  review_note: 300,
  history: 300,
  tracking_link: 220,
};

export const launchCreatorColumns = tableColumnKeys.map((key) => {
  const field = launchCreatorFields.find((item) => item.key === key);
  if (!field) throw new Error(`launch_creators is missing field ${key}`);
  return {
    key: field.key,
    label: field.label,
    type: field.type,
    config: field.config,
    editable: true,
    width: columnWidths[key],
    getValue: (row: LaunchCreator) => row.data[field.key] ?? null,
  };
}) satisfies DataColumn<LaunchCreator>[];
