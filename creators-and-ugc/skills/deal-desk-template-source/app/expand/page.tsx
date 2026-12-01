import { Suspense } from "react";
import { ExpandPage } from "@/components/desk/expand-page";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ExpandPage />
    </Suspense>
  );
}
