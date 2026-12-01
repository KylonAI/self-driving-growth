import { Suspense } from "react";
import { OutreachPage } from "@/components/desk/pages";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <OutreachPage />
    </Suspense>
  );
}
