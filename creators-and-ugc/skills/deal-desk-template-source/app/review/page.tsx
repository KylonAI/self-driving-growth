import { Suspense } from "react";
import { ReviewPage } from "@/components/desk/pages";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ReviewPage />
    </Suspense>
  );
}
