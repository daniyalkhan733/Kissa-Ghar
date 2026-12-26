import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ToastProvider } from "@/components/ToastProvider";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  themeColor: "#090814",
};

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"),
  title: {
    default: "Kissa Ghar — AI Animated Story Studio",
    template: "%s | Kissa Ghar",
  },
  description:
    "Plan, generate, refine, upscale, and export AI animated short videos end-to-end with Gemini Omni Flash.",
  applicationName: "Kissa Ghar",
  openGraph: {
    title: "Kissa Ghar — AI Animated Story Studio",
    description:
      "Plan, generate, refine, upscale, and export AI animated short videos end-to-end.",
    images: [{ url: "/brand/kissa-ghar-splash.png", width: 640, height: 360, alt: "Kissa Ghar" }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased`}
    >
      <body className="min-h-full bg-[#090814] text-[#f4f5fc] font-sans selection:bg-[#fcac20]/30 selection:text-amber-100">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
