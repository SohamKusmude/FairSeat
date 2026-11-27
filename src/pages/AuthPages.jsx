import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import bcrypt from "bcryptjs";
import { nextFailedAttemptState } from "../utils/accountRules";
import { code } from "../utils/appHelpers";

export function Auth({ data, update, mode }) {
  const register = mode === "register";
  const navigate = useNavigate();
  const location = useLocation();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [keep, setKeep] = useState(false);
  const [terms, setTerms] = useState(false);
  const [caps, setCaps] = useState(false);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const next = {};
    if (!email) next.email = "Enter your email";
    if (password.length < 8) next.password = "Use at least 8 characters";
    if (register) {
      if (!name.trim()) next.name = "Enter your name";
      if (phone && !/^\d{10}$/.test(phone)) next.phone = "Enter 10 digits";
      if (password !== confirm) next.confirm = "Passwords do not match";
      if (!terms) next.terms = "Accept the terms";
    }
    setErrors(next);
    if (Object.keys(next).length) return;

    setBusy(true);
    try {
      const normalizedEmail = email.toLowerCase();
      if (register) {
        if (
          data.accounts.some((account) => account.email === normalizedEmail)
        ) {
          setErrors({ email: "An account with this email already exists" });
          return;
        }
        await update((draft) => {
          const id = code("USR");
          draft.accounts.push({
            id,
            name: name.trim(),
            email: normalizedEmail,
            phone,
            role: "customer",
            passwordHash: bcrypt.hashSync(password, 10),
            reminders: true,
          });
          draft.session = { accountId: id, keep };
          return draft;
        });
      } else {
        const failed = data.failedAttempts?.[normalizedEmail] || {
          count: 0,
          until: 0,
        };
        if (failed.until > Date.now()) {
          setErrors({ password: "Wait 1 minute before trying again" });
          return;
        }
        const account = data.accounts.find(
          (item) => item.email === normalizedEmail,
        );
        if (!account || !bcrypt.compareSync(password, account.passwordHash)) {
          const now = Date.now();
          await update((draft) => {
            draft.failedAttempts = draft.failedAttempts || {};
            draft.failedAttempts[normalizedEmail] = nextFailedAttemptState(
              draft.failedAttempts[normalizedEmail],
              now,
            );
            return draft;
          });
          setErrors({ password: "Email or password is incorrect" });
          return;
        }
        await update((draft) => {
          draft.session = { accountId: account.id, keep };
          draft.failedAttempts = draft.failedAttempts || {};
          draft.failedAttempts[normalizedEmail] = { count: 0, until: 0 };
          return draft;
        });
      }
      navigate(
        location.state?.from ||
          (data.pendingSelection?.eventId
            ? `/events/${data.pendingSelection.eventId}`
            : "/"),
        { replace: true },
      );
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Unknown error";
      setErrors({ form: `Sign in could not be completed: ${detail}` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <Link className="brand-link" to="/">
          <img
            className="logo-light"
            src="/logo.svg"
            alt="FairSeat"
            onError={(event) => {
              event.currentTarget.style.display = "none";
            }}
          />
          <img
            className="logo-dark"
            src="/logo-dark.svg"
            alt="FairSeat"
            onError={(event) => {
              event.currentTarget.style.display = "none";
            }}
          />
        </Link>
        <h1>{register ? "Create account" : "Sign in"}</h1>
        <p className="demo-warning">Demo mode: do not use a real password.</p>
        {location.state?.authNotice && (
          <div className="success-note" role="status">
            {location.state.authNotice}
          </div>
        )}
        {errors.form && (
          <div className="error-banner" role="alert">
            {errors.form}
          </div>
        )}
        {register && (
          <label>
            Name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="name"
            />
            <small className="field-error">{errors.name}</small>
          </label>
        )}
        <label>
          Email
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
          />
          <small className="field-error">{errors.email}</small>
        </label>
        {register && (
          <label>
            Phone (optional)
            <input
              inputMode="numeric"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              autoComplete="tel"
            />
            <small className="field-error">{errors.phone}</small>
          </label>
        )}
        <label>
          Password
          <div className="password-input">
            <input
              type={show ? "text" : "password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              onKeyUp={(event) =>
                setCaps(event.getModifierState?.("CapsLock") || false)
              }
              autoComplete={register ? "new-password" : "current-password"}
            />
            <button
              type="button"
              onClick={() => setShow((value) => !value)}
              aria-label={show ? "Hide password" : "Show password"}
            >
              {show ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {caps && <small className="field-warning">Caps Lock is on</small>}
          <small className="field-error">{errors.password}</small>
        </label>
        {register && (
          <>
            <label>
              Confirm password
              <input
                type={show ? "text" : "password"}
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                autoComplete="new-password"
              />
              <small className="field-error">{errors.confirm}</small>
            </label>
            <label className="check-label">
              <input
                type="checkbox"
                checked={terms}
                onChange={(event) => setTerms(event.target.checked)}
              />
              <span>
                I accept the <Link to="/terms">Terms</Link> and{" "}
                <Link to="/privacy">Privacy Policy</Link>.
              </span>
            </label>
            <small className="field-error">{errors.terms}</small>
          </>
        )}
        {!register && (
          <div className="auth-options">
            <label className="check-label">
              <input
                type="checkbox"
                checked={keep}
                onChange={(event) => setKeep(event.target.checked)}
              />
              <span>Keep me signed in</span>
            </label>
            <Link to="/forgot-password">Forgot password</Link>
          </div>
        )}
        <button className="primary-button" type="submit" disabled={busy}>
          {busy ? "Please wait…" : register ? "Create account" : "Sign in"}
        </button>
        <Link className="text-link" to={register ? "/signin" : "/register"}>
          {register ? "Already have an account? Sign in" : "Create account"}
        </Link>
        {!register && (
          <div className="demo-accounts">
            <strong>Demo accounts</strong>
            <p>demo@fairseat.test / Demo@1234</p>
            <p>demo2@fairseat.test / Demo@1234</p>
            <p>organiser@fairseat.test / Org@12345</p>
          </div>
        )}
      </form>
    </div>
  );
}

export function Forgot({ update }) {
  const [email, setEmail] = useState("");
  const [link, setLink] = useState("");
  const [sent, setSent] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    const id = code("RESET");
    await update((draft) => {
      draft.resetLinks[id] = {
        email,
        expiresAt: Date.now() + 1800000,
        used: false,
      };
      return draft;
    });
    setLink(`${window.location.origin}/reset-password?code=${id}`);
    setSent(true);
  };
  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <h1>Forgot password</h1>
        <label>
          Email
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
          />
        </label>
        {sent && (
          <>
            <div className="success-note">
              If an account exists for this email, we sent a link
            </div>
            <div className="demo-reset">
              <strong>Demo link</strong>
              <a href={link}>Open reset link</a>
            </div>
          </>
        )}
        <button className="primary-button">Send reset link</button>
        <Link className="text-link" to="/signin">
          Back to sign in
        </Link>
      </form>
    </div>
  );
}

export function Reset({ data, update }) {
  const navigate = useNavigate();
  const codeParam = new URLSearchParams(useLocation().search).get("code");
  const reset = codeParam ? data.resetLinks[codeParam] : null;
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState("");
  const submit = async (e) => {
    e.preventDefault();
    if (!reset || reset.used || reset.expiresAt < Date.now()) {
      setMessage(
        reset?.used
          ? "This reset link has already been used."
          : "This reset link has expired.",
      );
      return;
    }
    if (password.length < 8 || password !== confirm) {
      setMessage("Use 8 characters and match both passwords.");
      return;
    }
    await update((draft) => {
      const account = draft.accounts.find((a) => a.email === reset.email);
      if (account) account.passwordHash = bcrypt.hashSync(password, 10);
      draft.session = null;
      draft.resetLinks[codeParam].used = true;
      return draft;
    });
    navigate("/signin", {
      replace: true,
      state: { authNotice: "Password changed. Sign in." },
    });
  };
  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <h1>Reset password</h1>
        {message && <div className="error-banner">{message}</div>}
        <label>
          New password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
          />
        </label>
        <label>
          Confirm password
          <input
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
          />
        </label>
        <button className="primary-button">Save new password</button>
      </form>
    </div>
  );
}
