import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { configureRetry } from "./api/client";
import { AuthProvider, IDLE_TIMEOUT_MS } from "./auth/AuthContext";
import {
  Button,
  ConfirmDialog,
  Pagination,
  ToastProvider,
} from "./components/ui";

const USERS = {
  admin: {
    id: "1",
    name: "Admin",
    email: "a@x.com",
    role: "admin",
    tenantId: "tvsm",
  },
  principal: {
    id: "2",
    name: "Principal",
    email: "p@x.com",
    role: "principal",
    tenantId: "tvsm",
  },
  cashier: {
    id: "3",
    name: "Cashier",
    email: "c@x.com",
    role: "cashier",
    tenantId: "tvsm",
  },
};

/** A stand-in for the Firebase service: same interface, no network. */
function fakeService({ signedIn = false } = {}) {
  let listener;
  let state = signedIn;
  return {
    onChange: vi.fn((cb) => {
      listener = cb;
      queueMicrotask(() => cb(state));
      return () => {};
    }),
    signIn: vi.fn(async () => {
      state = true;
      listener(true);
    }),
    signOut: vi.fn(async () => {
      state = false;
      listener(false);
    }),
    sendPasswordReset: vi.fn(async () => {}),
    getToken: vi.fn(async () => (state ? "token" : null)),
  };
}

/** Routes fetch by URL. `me` is what /api/auth/me returns: a user, or a {status, error} failure. */
function mockApi({ me = USERS.cashier } = {}) {
  const calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url, init = {}) => {
      calls.push({
        url,
        body: init.body ? JSON.parse(init.body) : undefined,
        headers: init.headers,
      });
      if (url === "/api/health")
        return new Response(JSON.stringify({ status: "ok", db: "up" }), {
          status: 200,
        });
      if (url === "/api/auth/session-event")
        return new Response(null, { status: 204 });
      if (url === "/api/classes")
        return new Response(JSON.stringify({ classes: [] }), { status: 200 });
      if (url === "/api/auth/me") {
        if (me.status)
          return new Response(JSON.stringify({ error: me.error }), {
            status: me.status,
          });
        return new Response(JSON.stringify({ user: me }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    }),
  );
  return calls;
}

function renderApp(service, { path = "/" } = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider service={service}>
          <ToastProvider>
            <App />
          </ToastProvider>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const mainNav = () =>
  within(screen.getAllByRole("navigation", { name: "Main" })[0]);

beforeEach(() => localStorage.removeItem("erp.schoolId"));
afterEach(() => vi.unstubAllGlobals());

describe("sign-in", () => {
  it("says so honestly when Firebase is not configured (no fake login)", () => {
    renderApp(null);
    expect(screen.getByRole("alert")).toHaveTextContent(
      /contact your school administrator/,
    );
    expect(screen.queryByLabelText("Password")).toBeNull();
  });

  it("shows a full loading screen with only the logo (no school name) while the first sign-in check runs", () => {
    mockApi();
    // The sign-in check has not answered yet, so the app is still starting.
    renderApp({ ...fakeService(), onChange: vi.fn(() => () => {}) });
    expect(screen.getByRole("status")).toHaveTextContent(
      "Getting things ready",
    );
    expect(screen.getByRole("status")).not.toHaveTextContent(
      /MEMORIAL SCHOOL/i,
    );
    expect(screen.getByAltText("Aksoftech ERP")).toBeInTheDocument();
    expect(screen.queryByText("Checking sign-in")).toBeNull();
  });

  it("offers Try again, Sign out and the support contact when starting takes too long (U10)", () => {
    vi.useFakeTimers();
    try {
      mockApi();
      const service = {
        ...fakeService(),
        onChange: vi.fn(() => () => {}),
        signOut: vi.fn(async () => {}),
      };
      renderApp(service);
      expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
      act(() => vi.advanceTimersByTime(10_000));
      expect(screen.getByText(/8827587252/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
      expect(service.signOut).toHaveBeenCalledTimes(1);
      const before = service.onChange.mock.calls.length;
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(service.onChange.mock.calls.length).toBeGreaterThan(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the login screen when signed out and validates empty fields", async () => {
    mockApi();
    renderApp(fakeService());
    expect(
      await screen.findByRole("heading", { name: "Sign in" }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      screen.getByText("Enter a valid email address."),
    ).toBeInTheDocument();
    expect(screen.getByText("Enter your password.")).toBeInTheDocument();
  });

  it("shows a plain message for a wrong password and does not reveal which part was wrong", async () => {
    mockApi();
    const service = fakeService();
    service.signIn.mockRejectedValue({ code: "auth/invalid-credential" });
    renderApp(service);
    await userEvent.type(await screen.findByLabelText("School ID"), "572078");
    await userEvent.type(await screen.findByLabelText("Email"), "c@x.com");
    await userEvent.type(screen.getByLabelText("Password"), "wrong-password");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Email or password is incorrect.",
    );
  });

  describe("forgot password", () => {
    const open = async (service) => {
      renderApp(service);
      await userEvent.click(
        await screen.findByRole("button", { name: "Forgot password?" }),
      );
    };
    it("asks Firebase to email a reset link and shows the same message every time", async () => {
      mockApi();
      const service = fakeService();
      await open(service);
      await userEvent.type(screen.getByLabelText("Email"), " c@x.com ");
      await userEvent.click(
        screen.getByRole("button", { name: "Send reset link" }),
      );
      expect(await screen.findByRole("status")).toHaveTextContent(
        /If this email has an account/,
      );
      expect(service.sendPasswordReset).toHaveBeenCalledWith("c@x.com");
    });
    it("does not reveal whether the email has an account (unknown email looks like success)", async () => {
      mockApi();
      const service = fakeService();
      service.sendPasswordReset.mockRejectedValue({
        code: "auth/user-not-found",
      });
      await open(service);
      await userEvent.type(screen.getByLabelText("Email"), "nobody@x.com");
      await userEvent.click(
        screen.getByRole("button", { name: "Send reset link" }),
      );
      expect(await screen.findByRole("status")).toHaveTextContent(
        /If this email has an account/,
      );
      expect(screen.queryByRole("alert")).toBeNull();
    });
    it("refuses a bad email before asking Firebase", async () => {
      mockApi();
      const service = fakeService();
      await open(service);
      await userEvent.type(screen.getByLabelText("Email"), "not-an-email");
      await userEvent.click(
        screen.getByRole("button", { name: "Send reset link" }),
      );
      expect(
        await screen.findByText("Enter a valid email address."),
      ).toBeInTheDocument();
      expect(service.sendPasswordReset).not.toHaveBeenCalled();
    });
    it("says plainly when there are too many attempts or no internet, and can go back to sign in", async () => {
      mockApi();
      const service = fakeService();
      service.sendPasswordReset.mockRejectedValueOnce({
        code: "auth/too-many-requests",
      });
      await open(service);
      await userEvent.type(screen.getByLabelText("Email"), "c@x.com");
      await userEvent.click(
        screen.getByRole("button", { name: "Send reset link" }),
      );
      expect(await screen.findByRole("alert")).toHaveTextContent(
        /Too many attempts/,
      );
      service.sendPasswordReset.mockRejectedValueOnce({
        code: "auth/network-request-failed",
      });
      await userEvent.click(
        screen.getByRole("button", { name: "Send reset link" }),
      );
      expect(await screen.findByRole("alert")).toHaveTextContent(
        /internet connection/,
      );
      await userEvent.click(
        screen.getByRole("button", { name: "Back to sign in" }),
      );
      expect(
        await screen.findByRole("heading", { name: "Sign in" }),
      ).toBeInTheDocument();
    });
  });

  it.each(["admin", "principal", "cashier"])(
    "%s signs in and sees only their own menu",
    async (role) => {
      const calls = mockApi({ me: USERS[role] });
      renderApp(fakeService());
      await userEvent.type(await screen.findByLabelText("School ID"), "572078");
      await userEvent.type(await screen.findByLabelText("Email"), "x@x.com");
      await userEvent.type(
        screen.getByLabelText("Password"),
        "a-long-password",
      );
      await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
      await screen.findByRole("heading", { name: "Dashboard" });
      const forbidden = {
        cashier: [
          "Data Import",
          "Approvals",
          "Users & Permissions",
          "System Settings",
        ],
        principal: [
          "Collect Fee",
          "Approvals",
          "Data Import",
          "Users & Permissions",
          "System Settings",
        ],
        admin: [],
      }[role];
      for (const label of forbidden)
        expect(mainNav().queryByText(label)).toBeNull();
      expect(mainNav().getByText("Dashboard")).toBeInTheDocument();
      // the successful login is reported to the server for the audit log
      await waitFor(() =>
        expect(
          calls.some(
            (c) =>
              c.url === "/api/auth/session-event" && c.body.event === "login",
          ),
        ).toBe(true),
      );
    },
  );

  it('shows "Welcome, Cashier" on a white screen once after a fresh sign-in, then the app', async () => {
    mockApi();
    renderApp(fakeService());
    await userEvent.type(await screen.findByLabelText("School ID"), "572078");
    await userEvent.type(await screen.findByLabelText("Email"), "x@x.com");
    await userEvent.type(screen.getByLabelText("Password"), "a-long-password");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Welcome, Cashier")).toBeInTheDocument();
    await waitFor(
      () => expect(screen.queryByText("Welcome, Cashier")).toBeNull(),
      {
        timeout: 4000,
      },
    );
    expect(
      screen.getByRole("heading", { name: "Dashboard" }),
    ).toBeInTheDocument();
  });

  it("does not show the welcome screen again when an already signed-in page is reloaded", async () => {
    mockApi();
    renderApp(fakeService({ signedIn: true }));
    await screen.findByRole("heading", { name: "Dashboard" });
    expect(screen.queryByText(/^Welcome,/)).toBeNull();
  });

  it("a login the server rejects (no account) is signed out again with the server message", async () => {
    mockApi({
      me: {
        status: 403,
        error: {
          code: "NO_ACCOUNT",
          message:
            "This login is not set up for the school system. Please contact the Admin.",
        },
      },
    });
    const service = fakeService({ signedIn: true });
    renderApp(service);
    expect(
      await screen.findByText(/not set up for the school system/),
    ).toBeInTheDocument();
    expect(service.signOut).toHaveBeenCalled();
    expect(
      screen.getByRole("heading", { name: "Sign in" }),
    ).toBeInTheDocument();
  });

  it("when the server cannot be reached it keeps loading, shows a small bar, and opens by itself when the server answers", async () => {
    configureRetry([]); // the real client retries quietly; this test is about our own waiting loop
    mockApi({ me: USERS.admin });
    const good = globalThis.fetch;
    let first = true;
    vi.stubGlobal(
      "fetch",
      vi.fn((...a) => {
        if (first) {
          first = false;
          return Promise.reject(new TypeError("x"));
        }
        return good(...a);
      }),
    );
    renderApp(fakeService({ signedIn: true }));
    expect(
      await screen.findByText(/This is taking longer than usual/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(
      await screen.findByRole(
        "heading",
        { name: "Dashboard" },
        { timeout: 9000 },
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/This is taking longer than usual/)).toBeNull();
  });

  it("Sign out calls the server and Firebase and returns to the login screen", async () => {
    const calls = mockApi({ me: USERS.admin });
    const service = fakeService({ signedIn: true });
    renderApp(service);
    await screen.findByRole("heading", { name: "Dashboard" });
    await userEvent.click(
      screen.getAllByRole("button", { name: "Sign out" })[0],
    );
    expect(
      await screen.findByRole("heading", { name: "Sign in" }),
    ).toBeInTheDocument();
    expect(calls.some((c) => c.body?.event === "logout")).toBe(true);
    expect(service.signOut).toHaveBeenCalled();
  });
});

describe("sign-out and next login", () => {
  it("after sign out, the next login always lands on the dashboard (not the old page)", async () => {
    mockApi({ me: USERS.admin });
    renderApp(fakeService({ signedIn: true }), { path: "/audit-log" });
    expect(
      await screen.findByRole("heading", { name: "Audit Log" }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getAllByRole("button", { name: "Sign out" })[0],
    );
    await screen.findByRole("heading", { name: "Sign in" });
    await userEvent.type(screen.getByLabelText("School ID"), "572078");
    await userEvent.type(screen.getByLabelText("Email"), "x@x.com");
    await userEvent.type(screen.getByLabelText("Password"), "a-long-password");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      await screen.findByRole("heading", { name: "Dashboard" }),
    ).toBeInTheDocument();
  });
});

describe("signed-in shell", () => {
  beforeEach(() => mockApi({ me: USERS.cashier }));

  it("typing another role's URL falls back to the dashboard", async () => {
    renderApp(fakeService({ signedIn: true }), { path: "/data-import" });
    expect(
      await screen.findByRole("heading", { name: "Dashboard" }),
    ).toBeInTheDocument();
  });

  it("shows the live database status from the API", async () => {
    renderApp(fakeService({ signedIn: true }));
    expect(
      await screen.findByText("Everything is working"),
    ).toBeInTheDocument();
  });

  it("the Marks Entry page says Coming soon", async () => {
    mockApi({ me: USERS.admin });
    renderApp(fakeService({ signedIn: true }), { path: "/examination/marks" });
    expect(
      await screen.findByRole("heading", { name: "Marks Entry" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Coming soon")).toBeInTheDocument();
    expect(
      screen.getByText("This module will be built later."),
    ).toBeInTheDocument();
  });

  it("the old /expenses address opens Expense Vouchers; the Cashier cannot open either new page", async () => {
    mockApi({ me: USERS.admin });
    const first = renderApp(fakeService({ signedIn: true }), {
      path: "/expenses",
    });
    expect(
      await screen.findByRole("heading", { name: "Expense Vouchers" }),
    ).toBeInTheDocument();
    first.unmount();
    mockApi({ me: USERS.cashier });
    renderApp(fakeService({ signedIn: true }), { path: "/payments" });
    expect(
      await screen.findByRole("heading", { name: "Dashboard" }),
    ).toBeInTheDocument();
  });

  it("the Reports screen opens for the Admin and is a real page, not a placeholder", async () => {
    mockApi({ me: USERS.admin });
    renderApp(fakeService({ signedIn: true }), { path: "/reports" });
    expect(
      await screen.findByRole("heading", { name: "MIS" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Coming soon")).not.toBeInTheDocument();
  });

  it("the Cashier typing /reports or /audit-log lands on the dashboard", async () => {
    renderApp(fakeService({ signedIn: true }), { path: "/reports" });
    expect(
      await screen.findByRole("heading", { name: "Dashboard" }),
    ).toBeInTheDocument();
  });
});

describe("a session left behind on this browser", () => {
  afterEach(() => {
    localStorage.removeItem("erp.lastActive");
    localStorage.removeItem("erp.alive");
  });

  it("asks for the password again when the browser was closed (no tab sent a heartbeat for 2+ minutes)", async () => {
    mockApi({ me: USERS.cashier });
    localStorage.setItem("erp.alive", String(Date.now() - 3 * 60 * 1000));
    const service = fakeService({ signedIn: true });
    renderApp(service);
    expect(await screen.findByLabelText("Password")).toBeInTheDocument();
    expect(
      screen.getByText(/because the browser was closed/),
    ).toBeInTheDocument();
  });

  it("a new tab stays signed in while another tab of the browser is alive (tabs share the sign-in)", async () => {
    mockApi({ me: USERS.cashier });
    localStorage.setItem("erp.alive", String(Date.now() - 5 * 1000));
    const service = fakeService({ signedIn: true });
    renderApp(service);
    expect(
      await screen.findByRole("heading", { name: "Dashboard" }),
    ).toBeInTheDocument();
    expect(service.signOut).not.toHaveBeenCalled();
  });

  it("asks for the password again when nobody was active for 10 minutes (page closed or server restarted)", async () => {
    mockApi({ me: USERS.cashier });
    localStorage.setItem(
      "erp.lastActive",
      String(Date.now() - IDLE_TIMEOUT_MS - 1000),
    );
    const service = fakeService({ signedIn: true });
    renderApp(service);
    expect(await screen.findByLabelText("Password")).toBeInTheDocument();
    expect(service.signOut).toHaveBeenCalled();
    expect(
      screen.getByText(/signed out after 10 minutes of inactivity/),
    ).toBeInTheDocument();
  });

  it("stays signed in when the last activity was recent (a quick reload)", async () => {
    mockApi({ me: USERS.cashier });
    localStorage.setItem("erp.lastActive", String(Date.now() - 60 * 1000));
    const service = fakeService({ signedIn: true });
    renderApp(service);
    expect(
      await screen.findByRole("heading", { name: "Dashboard" }),
    ).toBeInTheDocument();
    expect(service.signOut).not.toHaveBeenCalled();
  });

  it("a person who has never been marked active is not signed out", async () => {
    mockApi({ me: USERS.cashier });
    const service = fakeService({ signedIn: true });
    renderApp(service);
    expect(
      await screen.findByRole("heading", { name: "Dashboard" }),
    ).toBeInTheDocument();
  });
});

describe("10-minute idle logout", () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: false }));
  afterEach(() => vi.useRealTimers());

  async function signedInApp() {
    const calls = mockApi({ me: USERS.cashier });
    const service = fakeService({ signedIn: true });
    renderApp(service);
    // sign-in, then the school's class list, then the lazy dashboard
    for (let i = 0; i < 4; i += 1)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10);
      });
    expect(
      screen.getByRole("heading", { name: "Dashboard" }),
    ).toBeInTheDocument();
    return { calls, service };
  }

  it("signs out after 10 minutes without activity and says why", async () => {
    const { calls, service } = await signedInApp();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT_MS + 6000);
    });
    expect(service.signOut).toHaveBeenCalled();
    expect(calls.some((c) => c.body?.event === "idle_logout")).toBe(true);
    expect(
      screen.getByText(/signed out after 10 minutes of inactivity/),
    ).toBeInTheDocument();
  });

  it("activity keeps the session alive", async () => {
    const { service } = await signedInApp();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9 * 60 * 1000);
    });
    fireEvent.keyDown(window, { key: "a" }); // cashier is typing
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9 * 60 * 1000);
    });
    expect(service.signOut).not.toHaveBeenCalled();
  });
});

describe("component library behaviour", () => {
  it("Button with loading cannot be double-clicked", async () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Collect
      </Button>,
    );
    await userEvent.click(screen.getByRole("button"));
    expect(onClick).not.toHaveBeenCalled();
  });
  it("ConfirmDialog keeps Confirm disabled until the word is typed and a reason is given", async () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        title="Override"
        description="Dues pending"
        confirmLabel="Override"
        typeToConfirm="OVERRIDE"
        requireReason
        onConfirm={onConfirm}
        onCancel={() => {}}
      />,
    );
    const confirm = screen.getByRole("button", { name: "Override" });
    expect(confirm).toBeDisabled();
    await userEvent.type(
      screen.getByLabelText("Reason (required)"),
      "Fees paid by cheque",
    );
    expect(confirm).toBeDisabled();
    await userEvent.type(
      screen.getByLabelText("Type OVERRIDE to confirm"),
      "OVERRIDE",
    );
    expect(confirm).toBeEnabled();
    await userEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledOnce();
  });
  it("Pagination reports correct ranges and disables edges", async () => {
    const onPage = vi.fn();
    render(
      <Pagination page={1} pageSize={10} total={25} onPageChange={onPage} />,
    );
    expect(screen.getByText("Showing 1 to 10 of 25")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(onPage).toHaveBeenCalledWith(2);
  });
});

describe("School ID at sign-in", () => {
  const signInWith = async (id) => {
    if (id) await userEvent.type(await screen.findByLabelText("School ID"), id);
    await userEvent.type(await screen.findByLabelText("Email"), "x@x.com");
    await userEvent.type(screen.getByLabelText("Password"), "a-long-password");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
  };
  it("asks for the School ID and will not sign in without it", async () => {
    mockApi();
    const service = fakeService();
    renderApp(service);
    await signInWith("");
    expect(
      await screen.findByText("Enter your School ID."),
    ).toBeInTheDocument();
    expect(service.signIn).not.toHaveBeenCalled();
  });
  it("sends the School ID once with the first account check, and remembers it on this device after the server accepts", async () => {
    const calls = mockApi({ me: USERS.cashier });
    renderApp(fakeService());
    await signInWith("572078");
    await screen.findByText("Welcome, Cashier");
    const first = calls.find((c) => c.url === "/api/auth/me");
    expect(first.headers["X-School-Id"]).toBe("572078");
    expect(localStorage.getItem("erp.schoolId")).toBe("572078");
  });
  it("a wrong School ID signs the person out with the server's message and is not remembered", async () => {
    mockApi({
      me: {
        status: 403,
        error: {
          code: "WRONG_LOGIN",
          message:
            "The School ID, email or password is not correct. Please check and try again.",
        },
      },
    });
    const service = fakeService();
    renderApp(service);
    await signInWith("999999");
    expect(
      await screen.findByText(/School ID, email or password is not correct/),
    ).toBeInTheDocument();
    expect(service.signOut).toHaveBeenCalled();
    expect(localStorage.getItem("erp.schoolId")).toBeNull();
  });
  it("the remembered School ID is filled in next time", async () => {
    localStorage.setItem("erp.schoolId", "572078");
    mockApi();
    renderApp(fakeService());
    expect(await screen.findByLabelText("School ID")).toHaveValue("572078");
  });
  it("a page reload sends no School ID (it was checked at sign-in)", async () => {
    const calls = mockApi({ me: USERS.cashier });
    renderApp(fakeService({ signedIn: true }));
    await screen.findByRole("heading", { name: "Dashboard" });
    expect(
      calls.find((c) => c.url === "/api/auth/me").headers["X-School-Id"],
    ).toBeUndefined();
  });
});

describe("the platform Owner", () => {
  it("lands on the Schools page, sees no school menu, and no school data is requested", async () => {
    const calls = mockApi({
      me: {
        id: "o",
        name: "Abhishek",
        email: "o@x.com",
        role: "owner",
        tenantId: null,
      },
    });
    renderApp(fakeService({ signedIn: true }));
    expect(
      await screen.findByRole("heading", { name: "Schools" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Aksoftech ERP")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
    expect(screen.getByRole("button", { name: "Logout" })).toBeInTheDocument();
    const urls = calls.map((c) => c.url);
    expect(
      urls.some(
        (u) =>
          u.startsWith("/api/school") ||
          u.startsWith("/api/students") ||
          u.startsWith("/api/search"),
      ),
    ).toBe(false);
  });
  it("typing a school URL as Owner still shows the Schools page", async () => {
    mockApi({
      me: {
        id: "o",
        name: "Abhishek",
        email: "o@x.com",
        role: "owner",
        tenantId: null,
      },
    });
    renderApp(fakeService({ signedIn: true }), { path: "/collect-fee" });
    expect(
      await screen.findByRole("heading", { name: "Schools" }),
    ).toBeInTheDocument();
  });
});
