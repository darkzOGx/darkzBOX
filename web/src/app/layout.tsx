import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import "./shell.css";
import { LayoutWrapper } from "@/components/LayoutWrapper";
import { demo } from "@/lib/demo";

export const metadata: Metadata = {
  title: "darkzBOX · Outreach workspace",
  description: "Plan email campaigns, organize leads and manage conversations.",
};

export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <LayoutWrapper
          workers={process.env.WORKERS_ENABLED === "true"}
          demo={demo}
          name={demo ? "Alex Morgan" : process.env.ADMIN_USERNAME || "Admin"}
        >
          {children}
        </LayoutWrapper>
      </body>
    </html>
  );
}
