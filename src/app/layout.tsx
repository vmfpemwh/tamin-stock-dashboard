import type { Metadata } from "next";
import "./globals.css";
import { DashboardPreferencesProvider } from "@/components/DashboardPreferencesProvider";

export const metadata: Metadata = {
  title: "Tamin Stock OS | 개인 투자 대시보드",
  description: "보유종목, 관심종목, 투자논거, 분기 10-Q/어닝콜 추적 대시보드",
  appleWebApp: {
    capable: true,
    title: "Tamin Stock OS",
    statusBarStyle: "default",
  },
};

const THEME_INIT_SCRIPT = `
(function(){
  try {
    var t = localStorage.getItem('tamin-theme');
    if (t === 'light') {
      document.documentElement.classList.remove('dark');
    } else if (t === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      var isMobile = /iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || window.innerWidth < 768;
      if (isMobile) document.documentElement.classList.remove('dark');
      else document.documentElement.classList.add('dark');
    }
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen">
        <DashboardPreferencesProvider>{children}</DashboardPreferencesProvider>
      </body>
    </html>
  );
}
