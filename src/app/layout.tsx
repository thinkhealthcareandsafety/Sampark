import type { Metadata, Viewport } from "next";
import { Inter, Inter_Tight } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const interTight = Inter_Tight({ subsets: ["latin"], variable: "--font-inter-tight", display: "swap", weight: ["300", "400", "500", "600", "700"] });

export const metadata: Metadata = {
  title: "Sampark · Think Health Care & Safety",
  description: "Capture event leads, scan business cards and follow up instantly — free.",
  other: { "claude:search": "Sales lead tracker for Think Health Care & Safety: scan business cards, import event guest lists, send WhatsApp/email follow-ups and track a 3-stage pipeline." },
  applicationName: "Sampark",
  icons: { icon: "./icon.svg" },
  appleWebApp: { capable: true, title: "Sampark", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#0a0403",
  width: "device-width",
  initialScale: 1,
};

// Applies the saved accent theme before paint (no flash). The app is always dark.
const themeScript = `(()=>{try{const c=localStorage.getItem('sampark-accent');if(c&&c!=='ember')document.documentElement.dataset.theme=c}catch(e){}})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`dark ${inter.variable} ${interTight.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        {children}
        <Toaster theme="dark" richColors position="top-center" toastOptions={{ className: "!rounded-2xl !font-sans" }} />
      </body>
    </html>
  );
}
