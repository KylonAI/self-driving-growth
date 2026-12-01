export type QueryParams = Readonly<
  Record<string, string | number | boolean | null | undefined>
>;

export const queryKeys = {
  workspaceMembers: () => ["workspace", "members"] as const,
  launchClicks: {
    all: () => ["launch-clicks"] as const,
    detail: (launchId: string, postUrl: string | null) => [...queryKeys.launchClicks.all(), launchId, postUrl ?? ""] as const,
  },
  launchCreators: {
    all: () => ["launch-creators"] as const,
    list: (launchId: string) => [...queryKeys.launchCreators.all(), "list", launchId] as const,
  },
  launches: {
    all: () => ["launches"] as const,
    lists: () => [...queryKeys.launches.all(), "list"] as const,
    list: (params: QueryParams = {}) => [...queryKeys.launches.lists(), params] as const,
    details: () => [...queryKeys.launches.all(), "detail"] as const,
    detail: (launchId: string) => [...queryKeys.launches.details(), launchId] as const,
  },
};
