import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { decodeTechSession, TECH_SESSION_COOKIE } from "@/lib/tech/session";

const OPEN_TECH_PATHS = ["/tech/login", "/tech/invite", "/tech/manifest.webmanifest"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!pathname.startsWith("/tech") && !pathname.startsWith("/api/tech")) {
    return NextResponse.next();
  }
  if (OPEN_TECH_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) {
    return NextResponse.next();
  }
  if (pathname === "/api/tech/session" || pathname === "/api/tech/bootstrap") {
    return NextResponse.next();
  }

  const token = request.cookies.get(TECH_SESSION_COOKIE)?.value;
  if (decodeTechSession(token)) return NextResponse.next();

  if (pathname.startsWith("/api/tech")) {
    return NextResponse.json({ ok: false, error: "Sign in required" }, { status: 401 });
  }
  const login = new URL("/tech/login", request.url);
  login.searchParams.set("next", pathname);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/tech", "/tech/:path*", "/api/tech/:path*"],
};
