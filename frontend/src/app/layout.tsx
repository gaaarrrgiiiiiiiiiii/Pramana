import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Pramana — Synthetic Case Explorer",
  description: "Explore historical FIR counts with Kannada and English search, hotspot maps, and role-scoped access.",
};

import ExtensionErrorGuard from "@/components/ExtensionErrorGuard";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-[#050a0e] text-[#e0e7ef]">
        <ExtensionErrorGuard />
        {children}
      </body>
    </html>
  );
}
