import { Suspense } from "react";
import { PoolPage } from "@/components/desk/pages";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <PoolPage />
    </Suspense>
  );
}
