import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("../api/client", () => ({
  api: vi.fn(),
  configureAuth: vi.fn(),
}));
vi.mock("../auth/lastActive", () => ({
  markActive: vi.fn(),
  markAlive: vi.fn(),
  clearActive: vi.fn(),
  clearAlive: vi.fn(),
  wasClosed: () => false,
  isStale: () => false,
}));

import { api } from "../api/client";
import { AuthProvider } from "../auth/AuthContext";
import { Login } from "./Login";

/** A fake Firebase service: signing in succeeds, and the server then answers /api/auth/me. */
function fakeService() {
  let listener = null;
  return {
    getToken: async () => "t",
    onChange: (cb) => {
      listener = cb;
      queueMicrotask(() => cb(false));
      return () => {};
    },
    signIn: async () => {
      await listener(true);
    },
    signOut: vi.fn(async () => {
      await listener(false);
    }),
    sendPasswordReset: vi.fn(),
  };
}

describe("Login when the server refuses a sign-in Firebase accepted", () => {
  it("shows the reason in red and stops the spinner", async () => {
    const err = Object.assign(
      new Error(
        "The School ID, email or password is not correct. Please check and try again.",
      ),
      { status: 403 },
    );
    api.mockRejectedValueOnce(err);
    render(
      <AuthProvider service={fakeService()}>
        <Login />
      </AuthProvider>,
    );
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/school id/i), "572078");
    await user.type(screen.getByLabelText(/email/i), "a@b.co");
    await user.type(screen.getByLabelText(/^password/i), "secret-pass");
    await user.click(screen.getByRole("button", { name: /^sign in$/i }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/school id, email or password/i);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^sign in$/i })).toBeEnabled(),
    );
  });

  it("says the server is not responding when it is down, instead of spinning for ever", async () => {
    api.mockRejectedValueOnce(
      Object.assign(new Error("Service unavailable"), { status: 503 }),
    );
    render(
      <AuthProvider service={fakeService()}>
        <Login />
      </AuthProvider>,
    );
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/school id/i), "572078");
    await user.type(screen.getByLabelText(/email/i), "a@b.co");
    await user.type(screen.getByLabelText(/^password/i), "secret-pass");
    await user.click(screen.getByRole("button", { name: /^sign in$/i }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/server is not responding/i);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^sign in$/i })).toBeEnabled(),
    );
    expect(screen.getByLabelText(/school id/i)).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });
});
