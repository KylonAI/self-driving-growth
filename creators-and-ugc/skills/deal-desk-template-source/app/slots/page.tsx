import { Suspense } from "react";
import { SlotsPage } from "@/components/desk/pages";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <SlotsPage />
    </Suspense>
  );
}
