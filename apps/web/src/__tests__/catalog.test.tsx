import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CatalogBrowser } from "@/components/CatalogBrowser";
import { jsonResponse, renderWithProviders } from "./testUtils";

const sampleProducts = [
  {
    id: "prd-arc-headphones",
    slug: "arc-wireless-headphones",
    vendorId: "vnd-northstar",
    vendorName: "Northstar Goods",
    name: "Arc Wireless Headphones",
    category: "electronics",
    description: "Closed-back Bluetooth headphones with ANC.",
    specs: [],
    status: "active",
    imageTone: "slate",
    rating: 4.7,
    reviewCount: 142,
    updatedAt: "2026-12-18T10:00:00.000Z",
    skus: [
      {
        id: "sku-arc-blk",
        code: "NS-ARC-BLK",
        label: "Matte Black",
        attributes: { color: "Matte Black" },
        priceCents: 18900,
        stock: 28,
        lowStockThreshold: 8,
      },
    ],
  },
];

describe("CatalogBrowser", () => {
  it("renders catalog products and filters by search", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/catalog/categories")) {
        return Promise.resolve(
          jsonResponse({
            categories: [
              { id: "electronics", label: "Electronics", count: 1 },
              { id: "home", label: "Home", count: 0 },
              { id: "apparel", label: "Apparel", count: 0 },
              { id: "office", label: "Office", count: 0 },
            ],
          }),
        );
      }
      if (url.includes("q=nonexistent")) {
        return Promise.resolve(jsonResponse({ items: [], total: 0 }));
      }
      return Promise.resolve(jsonResponse({ items: sampleProducts, total: 1 }));
    });

    const user = userEvent.setup();
    renderWithProviders(<CatalogBrowser />);

    expect(await screen.findByText("Arc Wireless Headphones")).toBeInTheDocument();
    expect(screen.getByText("$189.00")).toBeInTheDocument();
    expect(screen.getByAltText("Arc Wireless Headphones")).toBeInTheDocument();

    const addButton = screen.getByRole("button", { name: "Add to Cart" });
    await user.click(addButton);
    expect(await screen.findByRole("button", { name: "Added" })).toBeInTheDocument();

    const search = screen.getByLabelText("Search catalog");
    await user.type(search, "nonexistent");

    expect(await screen.findByText("No matching products")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalled();
  });

  it("shows a safe error state without leaking stack traces", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/catalog/categories")) {
        return Promise.resolve(jsonResponse({ categories: [] }));
      }
      return Promise.resolve(
        jsonResponse(
          {
            error: {
              code: "INTERNAL_ERROR",
              message: "Something went wrong. Please try again later.",
            },
          },
          500,
        ),
      );
    });

    renderWithProviders(<CatalogBrowser />);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(
      screen.getByText("Something went wrong. Please try again later."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Error:/)).not.toBeInTheDocument();
  });

  it("falls back to local category SVG when an image fails to load", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/catalog/categories")) {
        return Promise.resolve(jsonResponse({ categories: [] }));
      }
      return Promise.resolve(
        jsonResponse({
          items: [
            {
              ...sampleProducts[0],
              imageUrl: "https://broken.example.com/missing.jpg",
            },
          ],
          total: 1,
        }),
      );
    });

    renderWithProviders(<CatalogBrowser />);
    const img = (await screen.findByAltText(
      "Arc Wireless Headphones",
    )) as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("https://broken.example.com/missing.jpg");

    fireEvent.error(img);
    expect(img.getAttribute("src")).toBe("/images/fallback-electronics.svg");
  });
});
