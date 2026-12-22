import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SellerCatalogManager } from "@/components/SellerCatalogManager";
import { jsonResponse, renderWithProviders } from "./testUtils";

describe("SellerCatalogManager", () => {
  it("validates create listing form before sending mutation", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/vendors")) {
        return Promise.resolve(
          jsonResponse({
            items: [{ id: "vnd-northstar", name: "Northstar Goods" }],
          }),
        );
      }
      return Promise.resolve(
        jsonResponse({ items: [], total: 0, defaultVendorId: "vnd-northstar" }),
      );
    });

    const user = userEvent.setup();
    renderWithProviders(<SellerCatalogManager />);

    expect(await screen.findByText("No listings yet")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /New listing/i }));
    const editor = screen.getByRole("region", { name: "Create listing" });
    await user.click(within(editor).getByRole("button", { name: "Create listing" }));

    expect(
      await screen.findByText("Product name must be at least 3 characters."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Description must be at least 10 characters."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("SKU code must be at least 3 characters."),
    ).toBeInTheDocument();
  });
});
