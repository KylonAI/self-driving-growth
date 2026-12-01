import { Suspense } from "react";
import { LaunchDetail } from "@/components/launch-detail";

export default async function LaunchDetailPage({
  params,
}: {
  params: Promise<{ launchId: string }>;
}) {
  const { launchId } = await params;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 lg:px-6">
      <Suspense>
        <LaunchDetail launchId={launchId} />
      </Suspense>
    </div>
  );
}
