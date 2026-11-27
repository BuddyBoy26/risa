import type { Metadata } from "next";
import "./globals.css";

// System fonts only: next/font/google downloads fonts at compile time, which stalls or fails offline
// and on slow networks (a reviewer running the zip shouldn't need Google Fonts to be reachable).

export const metadata: Metadata = {
  title: "Sponsor Growth Center",
  description: "Command center for festival sponsorship: funnel analytics, pipeline, tasks and an AI growth copilot.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">
        {children}
      </body>
    </html>
  );
}
