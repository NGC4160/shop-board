import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { decodeTechSession, TECH_SESSION_COOKIE } from "@/lib/tech/session";

const OPEN_TECH_PATHS = ["/tech/login", "/tech/invite", "/tech/manifest.webmanifest"];
const OPEN_MANAGER_PATHS = ["/manager/login", "/office/login"];

function isFrontDeskApi(pathname: string): boolean {
  return pathname === "/api/manager/front-desk" || pathname.startsWith("/api/manager/front-desk/");
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isTech = pathname.startsWith("/tech") || pathname.startsWith("/api/tech");
  const isStock = pathname.startsWith("/stock") || pathname.startsWith("/api/stock") || pathname === "/api/people";
  const isManager =
    pathname.startsWith("/manager") ||
    pathname.startsWith("/office") ||
    pathname.startsWith("/api/manager");
  if (!isTech && !isManager && !isStock) {
    return NextResponse.next();
  }

  if (isFrontDeskApi(pathname)) {
    return NextResponse.next();
  }

  if (OPEN_TECH_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) {
    return NextResponse.next();
  }
  if (OPEN_MANAGER_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) {
    return NextResponse.next();
  }
  if (pathname === "/api/tech/session" || pathname === "/api/tech/bootstrap") {
    return NextResponse.next();
  }

  const token = request.cookies.get(TECH_SESSION_COOKIE)?.value;
  if (decodeTechSession(token)) return NextResponse.next();

  if (pathname.startsWith("/api/tech") || pathname.startsWith("/api/manager") || pathname.startsWith("/api/stock") || pathname === "/api/people") {
    return NextResponse.json({ ok: false, error: "Sign in required" }, { status: 401 });
  }
  const login = new URL(isManager ? "/manager/login" : "/tech/login", request.url);
  login.searchParams.set("next", pathname);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: [
    "/tech",
    "/tech/:path*",
    "/api/tech/:path*",
    "/manager",
    "/manager/:path*",
    "/office",
    "/office/:path*",
    "/api/manager/:path*",
    "/stock",
    "/stock/:path*",
    "/api/stock/:path*",
    "/api/people",
  ],
};
