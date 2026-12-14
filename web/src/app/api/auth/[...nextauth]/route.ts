import NextAuth from "next-auth";
import { getToken } from "next-auth/jwt";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";

const auth = NextAuth(authOptions);
async function handler(request: NextRequest, context: { params: Promise<{ nextauth: string[] }> }) {
  const { nextauth } = await context.params;
  if (nextauth[1] === "google") {
    const token = await getToken({ req: request });
    if (token?.id !== "admin") return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const result = await auth(request, context);
  if (nextauth[0] === "callback" && nextauth[1] === "google") {
    const target = result.headers.get("location");
    if (target && new URL(target, request.url).pathname !== "/settings") {
      result.headers.set("location", "/settings?mailbox=failed");
    }
  }
  return result;
}
export { handler as GET, handler as POST };
