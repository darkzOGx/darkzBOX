import { getToken } from "next-auth/jwt";
import { NextRequest, NextResponse } from "next/server";
import { demo } from "./lib/demo";

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const read = request.method === "GET" || request.method === "HEAD";
  if (
    demo ||
    pathname.startsWith("/api/auth/") ||
    (read && ["/login", "/api/track/click", "/api/track/open", "/api/health"].includes(pathname))
  ) {
    return NextResponse.next();
  }
  const token = await getToken({ req: request });
  if (token?.id === "admin") return NextResponse.next();
  if (!read || pathname.startsWith("/api/")) return new NextResponse(null, { status: 401 });
  const login = new URL("/login", process.env.NEXTAUTH_URL || request.url);
  login.searchParams.set("callbackUrl", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!_next/static/|_next/image$|favicon.ico$|icon.svg$).*)"],
};
