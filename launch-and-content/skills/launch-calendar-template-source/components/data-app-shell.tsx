"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export interface DataAppShellProps {
  children: ReactNode;
}

export function DataAppShell({ children }: DataAppShellProps) {
  const pathname = usePathname();
  if (pathname === "/present" || pathname.startsWith("/present/")) return children;

  return (
    <main className="h-screen overflow-hidden bg-background">
      <div className="flex h-full min-h-0 flex-col overflow-hidden">{children}</div>
    </main>
  );
}
