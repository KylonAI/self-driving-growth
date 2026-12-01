import { Suspense } from "react";
import { LaunchCalendar } from "@/components/launch-calendar";
import { Skeleton } from "@/components/ui/skeleton";

export default function CalendarPage() {
  return (
    <Suspense fallback={<Skeleton className="m-6 min-h-[520px] rounded-lg" />}>
      <LaunchCalendar />
    </Suspense>
  );
}
