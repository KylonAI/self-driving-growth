import { CreatorDetail } from "@/components/desk/creator-detail";

export default async function CreatorPage({
  params,
}: {
  params: Promise<{ creatorId: string }>;
}) {
  const { creatorId } = await params;
  return <CreatorDetail creatorId={decodeURIComponent(creatorId)} />;
}
