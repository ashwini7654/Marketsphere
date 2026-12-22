import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CheckoutForm } from "@/components/CheckoutForm";
import { jsonResponse, renderWithProviders } from "./testUtils";

function seedCart() {
  window.localStorage.setItem(
    "marketsphere.cart.v1",
    JSON.stringify([
      {
        productId: "prd-arc-headphones",
        productName: "Arc Wireless Headphones",
        vendorName: "Northstar Goods",
        skuId: "sku-arc-blk",
        skuCode: "NS-ARC-BLK",
        skuLabel: "Matte Black",
        priceCents: 18900,
        maxStock: 10,
        imageTone: "slate",
        quantity: 1,
      },
    ]),
  );
}

describe("CheckoutForm", () => {
  it("shows Zod validation errors for invalid form input", async () => {
    seedCart();
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, "fetch");

    renderWithProviders(<CheckoutForm />);

    await user.click(screen.getByRole("button", { name: /Place order/i }));

    expect(await screen.findByText("Full name is required.")).toBeInTheDocument();
    expect(
      screen.getByText("Enter a valid email address."),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("submits valid order and renders confirmation state", async () => {
    seedCart();
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        {
          item: {
            id: "ORD-1099",
            customerName: "Sam Rivera",
            customerEmail: "sam@example.com",
            status: "confirmed",
            shippingAddress: {
              fullName: "Sam Rivera",
              email: "sam@example.com",
              addressLine1: "100 Main St",
              city: "Austin",
              state: "TX",
              postalCode: "78701",
              country: "US",
            },
            paymentMethod: "card_placeholder",
            items: [],
            subtotalCents: 18900,
            shippingCents: 0,
            taxCents: 1512,
            totalCents: 20412,
            timeline: [],
            createdAt: "2026-12-22T07:00:00.000Z",
          },
        },
        201,
      ),
    );

    renderWithProviders(<CheckoutForm />);

    await user.type(screen.getByLabelText("Full name"), "Sam Rivera");
    await user.type(screen.getByLabelText("Email"), "sam@example.com");
    await user.type(screen.getByLabelText("Street address"), "100 Main St");
    await user.type(screen.getByLabelText("City"), "Austin");
    await user.type(screen.getByLabelText("State / Region"), "TX");
    await user.type(screen.getByLabelText("Postal code"), "78701");

    await user.click(screen.getByRole("button", { name: /Place order/i }));

    expect(await screen.findByText("Order confirmed")).toBeInTheDocument();
    expect(screen.getByText("ORD-1099")).toBeInTheDocument();
  });
});
