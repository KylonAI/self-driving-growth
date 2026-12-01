export type QueryParams = Readonly<
  Record<string, string | number | boolean | null | undefined>
>;

export const queryKeys = {
  workspaceMembers: () => ["workspace", "members"] as const,
  creators: {
    all: () => ["creators"] as const,
    list: () => [...queryKeys.creators.all(), "list"] as const,
  },
  activities: {
    all: () => ["activities"] as const,
    list: () => [...queryKeys.activities.all(), "list"] as const,
  },
};
