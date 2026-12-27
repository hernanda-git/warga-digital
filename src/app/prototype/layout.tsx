import type { Metadata } from "next";
import "./prototype.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Design Lab | Warga Digital",
  robots: { index: false, follow: false },
};
export default function PrototypeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
