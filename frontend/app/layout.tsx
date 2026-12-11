import type { Metadata } from "next";
import "../styles/globals.css";
import "leaflet/dist/leaflet.css";

export const metadata: Metadata = {
  title: "DZAgri | Sustainable agriculture",
  description: "Water-aware farm planning for Algeria.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
