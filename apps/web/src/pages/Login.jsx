import { useId, useState } from "react";
import { useForceLight } from "../layout/theme";
import { SOFTWARE } from "@erp/shared";
import { getRememberedSchoolId } from "../auth/rememberedSchool";
import { useAuth } from "../auth/AuthContext";

/** One labelled field with its own error line (the line keeps its height, so the card never jumps). */
function Field({ label, error, trailing, ...input }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-ink">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-err` : undefined}
          className={`min-h-11 w-full rounded-input border bg-surface px-3.5 text-base text-ink outline-none transition-shadow focus:border-brand focus:ring-4 focus:ring-brand/15 ${
            error ? "border-danger" : "border-line hover:border-brand/40"
          } ${trailing ? "pr-16" : ""}`}
          {...input}
        />
        {trailing}
      </div>
      <p
        id={`${id}-err`}
        className="mt-0.5 min-h-4 text-xs text-danger sm:min-h-5 sm:text-sm"
      >
        {error || ""}
      </p>
    </div>
  );
}

/**
 * Login screen: Aksoftech (the company) and one sign-in card. No school details here, because the School ID
 * typed below decides which school the person enters. Field errors and the server / Firebase
 * message are shown in plain words. Built with Tailwind like every other screen.
 */
export function Login() {
  const { signIn, sendPasswordReset, notice, refusedCount } = useAuth();
  const [schoolId, setSchoolId] = useState(getRememberedSchoolId);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false); // the "Forgot password" form instead of sign in
  const [resetSent, setResetSent] = useState(false);

  // Firebase accepted the password but the server refused the sign-in (for example a wrong
  // School ID): stop the spinner and show the reason in red, where people look for errors.
  const [seenRefusals, setSeenRefusals] = useState(refusedCount);
  if (seenRefusals !== refusedCount) {
    setSeenRefusals(refusedCount);
    setBusy(false);
    setFormError(notice ?? "");
  }

  async function onForgot(e) {
    e.preventDefault();
    if (busy) return;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
      setErrors({ email: "Enter a valid email address." });
      return;
    }
    setErrors({});
    setFormError("");
    setBusy(true);
    try {
      await sendPasswordReset(email.trim());
      setResetSent(true);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function openForgot() {
    setForgot(true);
    setResetSent(false);
    setErrors({});
    setFormError("");
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (busy) return;
    const next = {};
    if (!/^[A-Za-z0-9]{4,20}$/.test(schoolId.trim()))
      next.schoolId = "Enter your School ID.";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()))
      next.email = "Enter a valid email address.";
    if (!password) next.password = "Enter your password.";
    setErrors(next);
    setFormError("");
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    try {
      await signIn(email.trim(), password, schoolId.trim());
    } catch (err) {
      setFormError(err.message);
      setBusy(false);
    }
  }

  useForceLight();
  const field = (k, v) => (e) => {
    v(e.target.value);
    if (errors[k]) setErrors((c) => ({ ...c, [k]: undefined }));
    if (formError) setFormError("");
  };
  return (
    <main
      className="flex min-h-dvh flex-col items-center justify-center overflow-x-hidden px-4 py-6 sm:px-6"
      style={{ backgroundColor: "rgb(var(--bg-app))" }}
    >
      <div className="grid w-full max-w-sm overflow-hidden rounded-card border border-line bg-surface shadow-lift lg:max-w-4xl lg:grid-cols-[1.1fr_1fr]">
        {/* Company panel: a slim header on phones, a full side panel on desktop */}
        <section className="flex items-center gap-3 border-b border-line bg-app px-5 py-3 lg:flex-col lg:items-start lg:justify-between lg:gap-8 lg:border-b-0 lg:border-r lg:px-9 lg:py-9">
          <div className="flex items-center gap-3 lg:flex-col lg:items-start lg:gap-5">
            <img
              src="/ak.jpg"
              alt="Aksoftech logo"
              className="h-10 w-10 shrink-0 rounded-full bg-white object-contain lg:h-20 lg:w-20"
            />
            <div>
              <h1 className="text-lg font-extrabold leading-tight tracking-tight text-brand-ink lg:text-3xl">
                Aksoftech ERP
              </h1>
              <p className="text-xs text-ink-muted lg:mt-2 lg:text-base">
                School ERP &amp; fee management
              </p>
            </div>
          </div>
          <dl className="ml-auto hidden text-sm text-ink lg:ml-0 lg:block">
            <dt className="text-xs font-bold text-ink-muted">
              Developed by
            </dt>
            <dd className="font-semibold text-ink">{SOFTWARE.madeBy}</dd>
            <dd>
              <a
                className="hover:text-brand-ink"
                href={`tel:${SOFTWARE.phone.replace(/\s/g, "")}`}
              >
                {SOFTWARE.phone}
              </a>
            </dd>
            <dd>
              <a
                className="break-all hover:text-brand-ink"
                href={`mailto:${SOFTWARE.email}`}
              >
                {SOFTWARE.email}
              </a>
            </dd>
          </dl>
        </section>

        <div className="px-5 pb-4 pt-5 text-ink sm:px-8 sm:pb-6 sm:pt-7 lg:px-10 lg:py-10">
          {forgot ? (
            <form
              onSubmit={onForgot}
              noValidate
              className="flex flex-col gap-2 sm:gap-3"
            >
              <div>
                <h2 className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
                  Forgot password
                </h2>
                <p className="mt-0.5 text-sm text-ink-muted">
                  Enter your email. We send a link to set a new password.
                </p>
              </div>
              <Field
                label="Email"
                type="email"
                name="email"
                autoComplete="username"
                autoFocus
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={email}
                error={errors.email}
                onChange={field("email", setEmail)}
              />
              {resetSent && (
                <p
                  role="status"
                  className="rounded-input bg-brand-soft px-3 py-2 text-sm text-brand-ink"
                >
                  If this email has an account, a link to set a new password has
                  been sent. Check your inbox and spam folder. The link works
                  once and for a short time only.
                </p>
              )}
              {formError && (
                <p
                  role="alert"
                  className="rounded-input border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger"
                >
                  {formError}
                </p>
              )}
              <button
                type="submit"
                disabled={busy}
                aria-busy={busy || undefined}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-brand text-base font-bold text-white transition hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-70"
              >
                {busy
                  ? "Sending…"
                  : resetSent
                    ? "Send the link again"
                    : "Send reset link"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setForgot(false);
                  setFormError("");
                }}
                className="min-h-10 text-sm font-semibold text-brand-ink hover:underline"
              >
                Back to sign in
              </button>
            </form>
          ) : (
            <form
              onSubmit={onSubmit}
              noValidate
              className="flex flex-col gap-2 sm:gap-3"
            >
              <div>
                <h2 className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
                  Sign in
                </h2>
                <p className="mt-0.5 text-sm text-ink-muted">
                  Enter your School ID, email and password.
                </p>
              </div>

              {notice && notice !== formError && (
                <p
                  role="status"
                  className="rounded-input bg-brand-soft px-3 py-2 text-sm text-brand-ink"
                >
                  {notice}
                </p>
              )}

              <div className="flex flex-col">
                <Field
                  label="School ID"
                  name="schoolId"
                  autoComplete="organization"
                  autoFocus={!schoolId}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  inputMode="text"
                  maxLength={20}
                  value={schoolId}
                  error={errors.schoolId}
                  onChange={field("schoolId", setSchoolId)}
                />
                <Field
                  label="Email"
                  type="email"
                  name="email"
                  autoComplete="username"
                  autoFocus={!!schoolId}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={email}
                  error={errors.email}
                  onChange={field("email", setEmail)}
                />
                <Field
                  label="Password"
                  type={showPassword ? "text" : "password"}
                  name="password"
                  autoComplete="current-password"
                  value={password}
                  error={errors.password}
                  onChange={field("password", setPassword)}
                  trailing={
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={
                        showPassword ? "Hide password" : "Show password"
                      }
                      aria-pressed={showPassword}
                      className="absolute inset-y-0 right-1 my-auto h-9 rounded-lg px-3 text-xs font-bold text-brand-ink hover:bg-brand-soft"
                    >
                      {showPassword ? "Hide" : "Show"}
                    </button>
                  }
                />
                <button
                  type="button"
                  onClick={openForgot}
                  className="-mt-1 mb-1 self-end text-sm font-semibold text-brand-ink hover:underline"
                >
                  Forgot password?
                </button>
              </div>

              {formError && (
                <p
                  role="alert"
                  className="rounded-input border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger"
                >
                  {formError}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                aria-busy={busy || undefined}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-brand text-base font-bold text-white transition hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-70"
              >
                {busy && (
                  <span
                    aria-hidden
                    className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
                  />
                )}
                {busy ? "Signing in…" : "Sign in"}
              </button>
            </form>
          )}
          <p className="mt-3 text-center text-[11px] leading-relaxed text-ink-muted lg:hidden">
            {SOFTWARE.madeBy} · {SOFTWARE.phone}
            <br />© {SOFTWARE.year} Aksoftech · All rights reserved.
          </p>
        </div>
      </div>
      <p className="mt-4 hidden text-xs text-ink-muted lg:block">
        © {SOFTWARE.year} Aksoftech · All rights reserved.
      </p>
    </main>
  );
}
