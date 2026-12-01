import { Suspense } from "react";
import { TodayPage } from "@/components/desk/today-page";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <TodayPage />
    </Suspense>
  );
}
