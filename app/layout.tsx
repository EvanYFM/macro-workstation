import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "宏观交易工作台 | 宏观六变量分析",
  description: "以增长、通胀、货币政策、财政供给、流动性杠杆和全球美元组织的跨资产宏观交易工作台。",
  icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" },
  openGraph: { title: "宏观交易工作台", description: "从宏观六变量到跨资产结果与下一验证点。", images: ["/og.png"] },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
