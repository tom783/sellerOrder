import type { Metadata } from "next";
import type { ReactNode } from "react";
import localFont from "next/font/local";
import "./tokens.css";
import "./globals.css";

const pretendard = localFont({ src: "../fonts/PretendardVariable.woff2", weight: "100 900", display: "swap", variable: "--font-pretendard" });
export const metadata: Metadata = { title: "sellerOrder", description: "상품을 기준으로 판매를 관리합니다.", referrer: "no-referrer" };
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="ko" className={pretendard.variable}><body>{children}</body></html>;
}
