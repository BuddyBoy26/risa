import { Shell } from "@/components/shell";

/** Signed-in area: sidebar, date bar and Copilot. (Login lives outside this group.) */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <Shell>{children}</Shell>;
}
