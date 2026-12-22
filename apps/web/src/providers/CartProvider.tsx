"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { CartItem } from "@/lib/types";

const CART_STORAGE_KEY = "marketsphere.cart.v1";

interface CartContextValue {
  items: CartItem[];
  itemCount: number;
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  addItem: (item: Omit<CartItem, "quantity">, quantity?: number) => void;
  updateQuantity: (skuId: string, quantity: number) => void;
  removeItem: (skuId: string) => void;
  clearCart: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);

const FREE_SHIPPING_THRESHOLD_CENTS = 15000;
const FLAT_SHIPPING_CENTS = 1200;
const TAX_RATE = 0.08;

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(CART_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          setItems(parsed as CartItem[]);
        }
      }
    } catch {
      // Ignore corrupt localStorage entries safely.
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Ignore storage quota errors safely.
    }
  }, [items, hydrated]);

  const addItem = useCallback(
    (incoming: Omit<CartItem, "quantity">, quantity = 1) => {
      setItems((prev) => {
        const existingIndex = prev.findIndex((i) => i.skuId === incoming.skuId);
        if (existingIndex === -1) {
          const clamped = Math.max(1, Math.min(quantity, incoming.maxStock));
          return [...prev, { ...incoming, quantity: clamped }];
        }
        return prev.map((entry, idx) =>
          idx === existingIndex
            ? {
                ...entry,
                maxStock: incoming.maxStock,
                priceCents: incoming.priceCents,
                quantity: Math.min(
                  entry.quantity + quantity,
                  incoming.maxStock,
                ),
              }
            : entry,
        );
      });
    },
    [],
  );

  const updateQuantity = useCallback((skuId: string, quantity: number) => {
    setItems((prev) => {
      if (quantity <= 0) {
        return prev.filter((item) => item.skuId !== skuId);
      }
      return prev.map((item) =>
        item.skuId === skuId
          ? { ...item, quantity: Math.min(quantity, item.maxStock) }
          : item,
      );
    });
  }, []);

  const removeItem = useCallback((skuId: string) => {
    setItems((prev) => prev.filter((item) => item.skuId !== skuId));
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
  }, []);

  const value = useMemo<CartContextValue>(() => {
    const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
    const subtotalCents = items.reduce(
      (sum, item) => sum + item.priceCents * item.quantity,
      0,
    );
    const shippingCents =
      subtotalCents === 0
        ? 0
        : subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS
          ? 0
          : FLAT_SHIPPING_CENTS;
    const taxCents = Math.round(subtotalCents * TAX_RATE);
    const totalCents = subtotalCents + shippingCents + taxCents;

    return {
      items,
      itemCount,
      subtotalCents,
      shippingCents,
      taxCents,
      totalCents,
      addItem,
      updateQuantity,
      removeItem,
      clearCart,
    };
  }, [items, addItem, updateQuantity, removeItem, clearCart]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error("useCart must be used within a CartProvider");
  }
  return ctx;
}
