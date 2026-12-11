import type { Metadata } from "next";
import "../styles/globals.css";

export const metadata: Metadata = {
  title: "DZAgri | Sustainable agriculture",
  description: "A starter platform for sustainable agriculture in Algeria.",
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
