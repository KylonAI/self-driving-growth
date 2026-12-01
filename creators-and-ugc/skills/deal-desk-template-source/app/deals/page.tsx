import { Suspense } from "react";
import { DealsPage } from "@/components/desk/pages";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <DealsPage />
    </Suspense>
  );
}
