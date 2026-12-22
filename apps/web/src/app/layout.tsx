import type { Metadata } from "next";
import { AppHeader } from "@/components/AppHeader";
import { AuthProvider } from "@/providers/AuthProvider";
import { CartProvider } from "@/providers/CartProvider";
import { QueryProvider } from "@/providers/QueryProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "MarketSphere",
  description: "Multi-vendor commerce, inventory, and order platform",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-zinc-50 text-zinc-900 antialiased">
        <QueryProvider>
          <AuthProvider>
            <CartProvider>
              <div className="flex min-h-screen flex-col">
                <AppHeader />
                <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
                  {children}
                </main>
              </div>
            </CartProvider>
          </AuthProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
