import { Suspense } from "react";
import { ListPage } from "@/components/desk/list-page";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ListPage />
    </Suspense>
  );
}
