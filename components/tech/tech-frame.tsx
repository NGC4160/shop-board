"use client";

import { usePathname } from "next/navigation";

const SIGN_IN_PATHS = ["/tech/login", "/tech/invite"];

/** Sign-in pages wear the house style. The rest of /tech keeps its own frame. */
export function TechFrame({ techClass, houseClass, children }: { techClass: string; houseClass: string; children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  if (SIGN_IN_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) {
    return <div className={houseClass}>{children}</div>;
  }
  return (
    <div className={techClass}>
      <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-4 pb-8 pt-4">{children}</div>
    </div>
  );
}
