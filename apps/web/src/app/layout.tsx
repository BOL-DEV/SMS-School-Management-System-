import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { ToastProvider } from "@/components/ui/toast";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Elimstac School Management Platform",
  description:
    "Multi-tenant academic operations, result processing, signed report cards & branded school portals.",
};

const BOOTSTRAP_THEME_SCRIPT = `
(function () {
  try {
    var root = document.documentElement;
    var theme = window.localStorage.getItem("bolxolve_theme");
    if (theme === "dark") {
      root.classList.add("dark");
    } else if (theme === "light") {
      root.classList.remove("dark");
    }
    var path = window.location.pathname || "/";
    if (path.indexOf("/platform") === 0) return;
    var hex = window.localStorage.getItem("bolxolve_org_accent:" + window.location.host);
    if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return;
    var r = parseInt(hex.slice(1, 3), 16);
    var g = parseInt(hex.slice(3, 5), 16);
    var b = parseInt(hex.slice(5, 7), 16);
    var toLin = function (c) {
      var s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    var lum = 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
    var ink = lum > 0.34 ? "#08090B" : "#FAF8F3";
    var delta = ((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255) > 0.35 ? -18 : 20;
    var clamp = function (v) { return Math.max(0, Math.min(255, v)); };
    var toHex = function (v) { return clamp(v).toString(16).padStart(2, "0"); };
    var hover = "#" + toHex(r + delta) + toHex(g + delta) + toHex(b + delta);
    root.style.setProperty("--brand-primary", hex.toUpperCase());
    root.style.setProperty("--brand-primary-hover", hover.toUpperCase());
    root.style.setProperty("--brand-primary-ink", ink);
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: BOOTSTRAP_THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
