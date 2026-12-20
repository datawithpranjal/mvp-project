import { NextResponse, type NextRequest } from "next/server";
import { personalHomepage } from "./lib/personal-homepage";

// Only plain browser landings on the personal domain. Existing TDF campaign
// URLs, app navigation, OAuth returns and both other hosts keep the app.
export function middleware(request: NextRequest) {
  const host = request.headers.get("host")?.toLowerCase().split(":")[0];
  const url = request.nextUrl;
  if (
    host !== "datawithpranjal.com" ||
    url.pathname !== "/" ||
    url.search ||
    !["GET", "HEAD"].includes(request.method) ||
    request.headers.get("accept")?.includes("text/x-component") ||
    request.headers.get("sec-fetch-dest") === "empty"
  ) {
    return NextResponse.next();
  }

  return new NextResponse(personalHomepage, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store"
    }
  });
}

export const config = {
  // Next strips client navigation headers before entering middleware, so
  // exclude them at match time, before a document can replace an RSC response.
  matcher: [{
    source: "/",
    has: [{ type: "host", value: "datawithpranjal\\.com" }],
    missing: [
      { type: "header", key: "rsc" },
      { type: "header", key: "next-router-state-tree" },
      { type: "header", key: "next-router-prefetch" }
    ]
  }]
};
