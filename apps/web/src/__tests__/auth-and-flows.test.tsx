import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LoginPage from "@/app/login/page";
import PromotionsPage from "@/app/promotions/page";
import { AuthProvider } from "@/providers/AuthProvider";
import { renderWithProviders } from "./testUtils";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
  usePathname: () => "/login",
}));

beforeEach(() => {
  pushMock.mockReset();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("Auth & Promotions flows", () => {
  it("validates login form and redirects on successful sign-in", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          accessToken: "acc-test-token",
          refreshToken: "ref-test-token",
          user: {
            id: "usr-cust-1",
            email: "buyer@marketsphere.test",
            role: "customer",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    renderWithProviders(
      <AuthProvider>
        <LoginPage />
      </AuthProvider>,
    );

    await user.click(screen.getByRole("button", { name: /sign in/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /valid email address/i,
    );

    await user.type(screen.getByLabelText(/email address/i), "buyer@marketsphere.test");
    await user.type(screen.getByLabelText(/password/i), "secret123");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/"));
  });

  it("renders promotions and validates a promo code", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                id: "prm-1",
                code: "WELCOME10",
                type: "percentage",
                value: 10,
                description: "10% off first order",
                minOrderCents: 2000,
                usedCount: 2,
                active: true,
              },
            ],
            total: 1,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            valid: true,
            code: "WELCOME10",
            type: "percentage",
            discountCents: 1000,
            finalSubtotalCents: 9000,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    renderWithProviders(<PromotionsPage />);

    expect(await screen.findByText("WELCOME10")).toBeInTheDocument();
    await user.type(screen.getByLabelText(/promo code/i), "welcome10");
    await user.click(screen.getByRole("button", { name: /check code/i }));

    expect(await screen.findByText(/WELCOME10 is valid/i)).toBeInTheDocument();
  });
});
