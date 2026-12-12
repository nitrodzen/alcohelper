import type { Metadata } from "next";
import { AppHeader } from "@/components/app-header";
import { Providers } from "@/components/providers";
import "./globals.css";
import "./bar.css";

export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#124737" };

export const metadata: Metadata = {
  title: "Alco Helper",
  appleWebApp: { capable: true, title: "Alco Helper", statusBarStyle: "default" },
  icons: { apple: "/app-192.png" },
  description: "Закрытый помощник для домашнего бара",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{document.documentElement.dataset.theme=localStorage.getItem('alco-theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')}catch{}`,
          }}
        />
      </head>
      <body>
        <Providers>
          <AppHeader />
          <main className="page-shell">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
