import { Suspense } from "react";
import { LaunchDetail } from "@/components/launch-detail";

export default async function LaunchPresentationPage({
  params,
}: {
  params: Promise<{ launchId: string }>;
}) {
  const { launchId } = await params;
  return (
    <div className="min-h-screen bg-background p-6">
      <Suspense>
        <LaunchDetail launchId={launchId} isolated />
      </Suspense>
    </div>
  );
}
