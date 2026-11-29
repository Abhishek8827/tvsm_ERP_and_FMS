import { useId, useState } from "react";
import { useForceLight } from "../layout/theme";
import { SOFTWARE } from "@erp/shared";
import { getRememberedSchoolId } from "../auth/rememberedSchool";
import { useAuth } from "../auth/AuthContext";

const BG =
  "radial-gradient(ellipse at 8% 18%, rgba(59,130,246,0.24), transparent 32%), radial-gradient(ellipse at 88% 78%, rgba(139,92,246,0.20), transparent 34%), radial-gradient(ellipse at 72% 8%, rgba(34,211,238,0.15), transparent 28%), linear-gradient(130deg, #E5EEFF 0%, #F4F1FF 52%, #E6F7FF 100%)";

/** One labelled field with its own error line (the line keeps its height, so the card never jumps). */
function Field({ label, error, trailing, ...input }) {
  const id = useId();
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1 block text-sm font-medium text-[#334155]"
      >
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-err` : undefined}
          className={`min-h-12 w-full rounded-md border bg-white px-3.5 text-base text-ink outline-none transition-shadow focus:border-[#2563eb] focus:ring-4 focus:ring-[#2563eb]/10 ${
            error ? "border-danger" : "border-[#cbd5e1] hover:border-[#94a3b8]"
          } ${trailing ? "pr-16" : ""}`}
          {...input}
        />
        {trailing}
      </div>
      <p id={`${id}-err`} className="mt-1 min-h-5 text-sm text-danger">
        {error || ""}
      </p>
    </div>
  );
}

/**
 * Login screen: school name, crest and a sign-in card. Field errors and the server / Firebase
 * message are shown in plain words. Built with Tailwind like every other screen.
 */
export function Login() {
  const { signIn, notice } = useAuth();
  const [schoolId, setSchoolId] = useState(getRememberedSchoolId);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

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
  return (
    <main
      className="relative flex min-h-dvh flex-col overflow-x-hidden lg:h-dvh lg:min-h-0 lg:items-center lg:justify-center lg:overflow-hidden lg:px-14 lg:py-5"
      style={{ backgroundColor: "#eff6ff", backgroundImage: BG }}
    >
      {/* Phone / tablet: picture on top, the sign-in card is a sheet with round top corners.
          Desktop (lg): one big card, picture left, sign-in right. */}
      <div className="flex w-full flex-1 flex-col lg:grid lg:max-w-310 lg:flex-none lg:grid-cols-[minmax(0,1.7fr)_minmax(350px,0.85fr)] lg:overflow-hidden lg:rounded-lg lg:border lg:border-white/80 lg:bg-white/95 lg:p-5 lg:shadow-[0_32px_90px_rgba(35,65,120,0.18)] lg:backdrop-blur lg:h-[calc(100dvh-40px)] lg:max-h-155">
        <section className="relative flex min-h-0 flex-1 flex-col overflow-hidden lg:justify-between lg:rounded-[1.4rem]">
          <div className="relative z-10 flex flex-col items-center gap-2 px-5 pt-5 text-center lg:flex-row lg:gap-5 lg:px-10 lg:pt-7 lg:text-left">
            <img
              src="/logo.jpg"
              alt="Th. Virendra Singh Memorial School emblem"
              className="h-16 w-16 shrink-0 object-contain mix-blend-multiply drop-shadow-[0_12px_24px_rgba(35,65,120,0.12)] sm:h-20 sm:w-20 lg:h-24 lg:w-24"
            />
            <div>
              <h1 className="text-balance text-base font-extrabold leading-[1.12] tracking-tight text-[#1e3a8a] sm:text-lg lg:text-[1.25rem] xl:text-[1.5rem]">
                TH. VIRENDRA SINGH MEMORIAL
                <br />
                SECONDARY SCHOOL
              </h1>
              <p className="mt-1 text-[11px] font-bold tracking-[0.32em] text-[#475569] lg:mt-2 lg:text-xs">
                NEPANAGAR
              </p>
            </div>
          </div>

          <div className="relative min-h-32 flex-1 px-4 pb-8 lg:absolute lg:inset-x-0 lg:bottom-16 lg:top-43.75 lg:px-0 lg:pb-0">
            <img
              src="/login_Illustration.png"
              alt="School administration illustration"
              className="h-full w-full object-contain object-center mix-blend-multiply"
            />
          </div>
          <span className="absolute bottom-5 left-1/2 z-20 hidden -translate-x-1/2 rounded-full border border-[#2563eb]/10 bg-white px-6 py-2 text-xs font-bold uppercase tracking-[0.12em] text-[#2563eb] shadow-sm lg:block">
            School ERP System
          </span>
        </section>

        <div className="relative z-10 -mt-7 flex flex-col justify-center  border-t border-[#e2e8f0] bg-white px-6 pb-6 pt-7 text-[#0f172a] shadow-[0_-12px_40px_rgba(15,23,42,0.08)] sm:px-12 lg:mt-0 lg:h-full lg:min-h-0 lg:rounded-lg lg:border lg:py-8 lg:shadow-none">
          <form
            onSubmit={onSubmit}
            noValidate
            className="mx-auto flex w-full max-w-md flex-col gap-3 lg:max-w-none lg:gap-4"
          >
            <div className="text-center">
              <img
                src="/ak.jpg"
                alt=""
                className="m-auto hidden h-17 w-17 object-contain mix-blend-color-burn shadow-amber-100 sm:block"
              />
              <h2 className="text-2xl font-extrabold tracking-tight text-[#0f172a] sm:mt-3.5 sm:text-3xl">
                Sign in
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-[#475569] lg:mt-2">
                Use your school account to continue.
              </p>
            </div>

            {notice && (
              <p
                role="status"
                className="rounded-md bg-[#eff6ff] px-3 py-2 text-sm text-[#1e3a8a]"
              >
                {notice}
              </p>
            )}

            <div className="flex flex-col gap-1">
              <Field
                label="School ID"
                name="schoolId"
                autoComplete="organization"
                autoFocus={!schoolId}
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                inputMode="text"
                value={schoolId}
                error={errors.schoolId}
                onChange={(e) => {
                  setSchoolId(e.target.value);
                  if (errors.schoolId)
                    setErrors((c) => ({ ...c, schoolId: undefined }));
                  if (formError) setFormError("");
                }}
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
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (errors.email)
                    setErrors((c) => ({ ...c, email: undefined }));
                  if (formError) setFormError("");
                }}
              />
              <Field
                label="Password"
                type={showPassword ? "text" : "password"}
                name="password"
                autoComplete="current-password"
                value={password}
                error={errors.password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errors.password)
                    setErrors((c) => ({ ...c, password: undefined }));
                  if (formError) setFormError("");
                }}
                trailing={
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={
                      showPassword ? "Hide password" : "Show password"
                    }
                    aria-pressed={showPassword}
                    className="absolute inset-y-0 right-1 my-auto h-9 rounded-lg px-3 text-xs font-bold text-[#2563eb] hover:bg-[#2563eb]/10"
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                }
              />
            </div>

            {formError && (
              <p
                role="alert"
                className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
              >
                {formError}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              aria-busy={busy || undefined}
              className="inline-flex min-h-13 items-center justify-center gap-2 rounded-md bg-[#2563eb] text-base font-bold text-white transition hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-70"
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
          <p className="mt-4 px-2 text-center text-[11px] leading-relaxed text-[#64748b] lg:hidden">
            © {SOFTWARE.year} · {SOFTWARE.madeBy} · All rights reserved.
          </p>
        </div>
      </div>
      <p className="absolute bottom-2 left-0 right-0 hidden px-2 text-center text-xs leading-relaxed text-[#475569] lg:block">
        © {SOFTWARE.year} · Developed by {SOFTWARE.madeBy} · All rights
        reserved.
      </p>
    </main>
  );
}
