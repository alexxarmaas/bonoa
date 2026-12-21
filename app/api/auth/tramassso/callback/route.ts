import { NextRequest, NextResponse } from "next/server";

export function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code") ?? "";
  const target = new URL("/profile", "https://bonoa.tramassso.com");
  target.hash = "tramassso=" + (/^[A-Za-z0-9_-]{40,64}$/.test(code) ? code : "invalid");
  const response = NextResponse.redirect(target, 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
