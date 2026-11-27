import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, ChevronRight } from "lucide-react";
import bcrypt from "bcryptjs";
import { getAccountDeletionBlockers } from "../utils/accountRules";

export function Settings({ data, update, account, choice, setChoice }) {
  const [dialog, setDialog] = useState("");
  const [message, setMessage] = useState("");
  const [saveError, setSaveError] = useState("");
  const [name, setName] = useState(account?.name || "");
  const [phone, setPhone] = useState(account?.phone || "");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const deletionBlockers = getAccountDeletionBlockers(data, account);

  const clearPasswordFields = () => {
    setPassword("");
    setNewPassword("");
    setConfirm("");
    setPasswordError("");
    setDeleteError("");
  };
  const closeDialog = () => {
    setDialog("");
    clearPasswordFields();
  };
  const openDialog = (nextDialog) => {
    clearPasswordFields();
    setSaveError("");
    setDialog(nextDialog);
  };
  const save = async (updater, text) => {
    setSaveError("");
    try {
      await update(updater);
      setMessage(text);
      closeDialog();
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Unknown error";
      setSaveError(`Changes could not be saved: ${detail}`);
    }
  };
  const savePassword = async () => {
    if (!bcrypt.compareSync(password, account.passwordHash)) {
      setPasswordError("Current password is wrong");
      return;
    }
    if (newPassword.length < 8 || newPassword !== confirm) {
      setPasswordError(
        "Use at least 8 characters and make both new passwords match.",
      );
      return;
    }
    await save((draft) => {
      draft.accounts.find((item) => item.id === account.id).passwordHash =
        bcrypt.hashSync(newPassword, 10);
      return draft;
    }, "Password changed");
  };
  const deleteAccount = async () => {
    if (!bcrypt.compareSync(password, account.passwordHash)) {
      setDeleteError("Current password is wrong");
      return;
    }
    await save((draft) => {
      draft.accounts = draft.accounts.filter((item) => item.id !== account.id);
      draft.session = null;
      return draft;
    }, "Account deleted");
  };

  return (
    <div className="page settings-page">
      <h1>Settings</h1>
      {message && (
        <div className="success-note" role="status">
          {message}
        </div>
      )}
      {saveError && (
        <div className="error-banner" role="alert">
          {saveError}
        </div>
      )}
      <section className="settings-card">
        <h2>Appearance</h2>
        <div className="theme-options">
          {[
            ["light", "Light"],
            ["dark", "Dark"],
            ["system", "Same as phone"],
          ].map(([value, label]) => (
            <button
              key={value}
              className={choice === value ? "selected" : ""}
              aria-pressed={choice === value}
              onClick={() => {
                setChoice(value);
                setMessage(`${label} theme selected`);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </section>
      {account ? (
        <>
          <section className="settings-card">
            <h2>Profile</h2>
            <button
              className="settings-row"
              onClick={() => openDialog("profile")}
            >
              <span>
                <strong>Name</strong>
                <small>{account.name}</small>
              </span>
              <ChevronRight size={18} />
            </button>
            <button
              className="settings-row"
              onClick={() => openDialog("profile")}
            >
              <span>
                <strong>Phone</strong>
                <small>{account.phone || "Not set"}</small>
              </span>
              <ChevronRight size={18} />
            </button>
          </section>
          <section className="settings-card">
            <h2>Security</h2>
            <button
              className="settings-row"
              onClick={() => openDialog("password")}
            >
              <span>
                <strong>Change password</strong>
              </span>
              <ChevronRight size={18} />
            </button>
            <button
              className="settings-row"
              onClick={() => openDialog("logout")}
            >
              <span>
                <strong>Sign out of all devices</strong>
              </span>
              <ChevronRight size={18} />
            </button>
          </section>
          <section className="settings-card">
            <h2>Notifications</h2>
            <label className="toggle-row">
              <span>
                <strong>Optional event reminders</strong>
                <small>
                  Booking, offer, refund and show-change messages stay on.
                </small>
              </span>
              <input
                type="checkbox"
                checked={account.reminders}
                onChange={(event) =>
                  update((draft) => {
                    draft.accounts.find(
                      (item) => item.id === account.id,
                    ).reminders = event.target.checked;
                    return draft;
                  })
                }
              />
            </label>
            <p className="demo-warning">
              In demo mode, nothing is really sent.
            </p>
          </section>
          <section className="settings-card">
            <h2>Account</h2>
            <button
              className="settings-row"
              onClick={() => openDialog("delete")}
            >
              <span>
                <strong>Delete account</strong>
              </span>
              <ChevronRight size={18} />
            </button>
          </section>
          <button
            className="danger-button"
            onClick={() => openDialog("signout")}
          >
            Sign out
          </button>
        </>
      ) : (
        <section className="settings-card">
          <h2>Account</h2>
          <Link className="settings-row" to="/signin">
            <span>
              <strong>Sign in</strong>
            </span>
            <ChevronRight size={18} />
          </Link>
        </section>
      )}
      <section className="settings-card">
        <h2>Help</h2>
        <Link className="settings-row" to="/help">
          <span>
            <strong>Support and policies</strong>
          </span>
          <ChevronRight size={18} />
        </Link>
      </section>
      {dialog && (
        <div
          className="dialog-backdrop"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) closeDialog();
          }}
        >
          <div
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-label={dialog}
          >
            {dialog === "profile" && (
              <>
                <h2>Edit profile</h2>
                <label>
                  Name
                  <input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                </label>
                <label>
                  Phone
                  <input
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                    inputMode="numeric"
                  />
                </label>
                {phone && !/^\d{10}$/.test(phone) && (
                  <small className="field-error">Enter 10 digits</small>
                )}
                <button
                  className="primary-button"
                  disabled={!name.trim() || (phone && !/^\d{10}$/.test(phone))}
                  onClick={() =>
                    save((draft) => {
                      const profile = draft.accounts.find(
                        (item) => item.id === account.id,
                      );
                      profile.name = name.trim();
                      profile.phone = phone;
                      return draft;
                    }, "Profile saved")
                  }
                >
                  Save
                </button>
              </>
            )}
            {dialog === "password" && (
              <>
                <h2>Change password</h2>
                <label>
                  Current password
                  <input
                    type="password"
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      setPasswordError("");
                    }}
                    autoComplete="current-password"
                  />
                </label>
                <label>
                  New password
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(event) => {
                      setNewPassword(event.target.value);
                      setPasswordError("");
                    }}
                    autoComplete="new-password"
                  />
                </label>
                <label>
                  Confirm password
                  <input
                    type="password"
                    value={confirm}
                    onChange={(event) => {
                      setConfirm(event.target.value);
                      setPasswordError("");
                    }}
                    autoComplete="new-password"
                  />
                </label>
                {passwordError && (
                  <small className="field-error" role="alert">
                    {passwordError}
                  </small>
                )}
                <button
                  className="primary-button"
                  disabled={newPassword.length < 8 || newPassword !== confirm}
                  onClick={() => void savePassword()}
                >
                  Save password
                </button>
              </>
            )}
            {dialog === "logout" && (
              <>
                <h2>Sign out all devices?</h2>
                <button
                  className="primary-button"
                  onClick={() =>
                    void save((draft) => {
                      draft.session = null;
                      return draft;
                    }, "Signed out on all devices")
                  }
                >
                  Sign out all devices
                </button>
              </>
            )}
            {dialog === "signout" && (
              <>
                <h2>Sign out?</h2>
                <button
                  className="primary-button"
                  onClick={() =>
                    void save((draft) => {
                      draft.session = null;
                      return draft;
                    }, "Signed out")
                  }
                >
                  Sign out
                </button>
              </>
            )}
            {dialog === "delete" && (
              <>
                <h2>Delete account</h2>
                {!deletionBlockers.canDelete ? (
                  <p className="error-banner">
                    {deletionBlockers.upcomingTickets
                      ? "You have upcoming tickets. "
                      : ""}
                    {deletionBlockers.upcomingEvents
                      ? "You have upcoming organised events. "
                      : ""}
                    {deletionBlockers.unfinishedRefunds
                      ? "You have unfinished refunds."
                      : ""}
                  </p>
                ) : (
                  <>
                    <label>
                      Password
                      <input
                        type="password"
                        value={password}
                        onChange={(event) => {
                          setPassword(event.target.value);
                          setDeleteError("");
                        }}
                        autoComplete="current-password"
                      />
                    </label>
                    {deleteError && (
                      <small className="field-error" role="alert">
                        {deleteError}
                      </small>
                    )}
                    <button
                      className="danger-button"
                      disabled={!password}
                      onClick={() => void deleteAccount()}
                    >
                      Confirm delete
                    </button>
                  </>
                )}
              </>
            )}
            <button className="text-button" onClick={closeDialog}>
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function Policy({ type, reset }) {
  const navigate = useNavigate();
  const [confirmReset, setConfirmReset] = useState(false);
  const content = {
    help: [
      "Help",
      "Demo text: This local prototype does not provide live customer support.",
      "Use Reset demo data to restore the sample shows and accounts.",
    ],
    terms: [
      "Terms",
      "Demo text: FairSeat is a local prototype. Events, bookings and payments shown here are for demonstration only.",
    ],
    privacy: [
      "Privacy",
      "Demo text: Account and ticket details are saved in this browser and are not sent to a FairSeat server.",
    ],
    refund: [
      "Refund rules",
      "Cancel until 6 hours before the show for 50% of the ticket price. The fee is not returned.",
      "Show changes or cancellations return ticket plus fee.",
    ],
  }[type];
  const confirmResetData = () => {
    reset();
    setConfirmReset(false);
    navigate("/", { replace: true });
  };

  return (
    <div className="page policy-page">
      <button className="back-link" onClick={() => navigate(-1)}>
        <ArrowLeft size={18} />
        Back
      </button>
      <h1>{content[0]}</h1>
      <section className="card">
        {content.slice(1).map((item) => (
          <p key={item}>{item}</p>
        ))}
        {type === "help" && (
          <p>
            <Link to="/terms">Terms</Link> · <Link to="/privacy">Privacy</Link>
          </p>
        )}
        {type === "help" && reset && (
          <button
            className="danger-button"
            onClick={() => setConfirmReset(true)}
          >
            Reset demo data
          </button>
        )}
      </section>
      {confirmReset && (
        <div className="dialog-backdrop">
          <section
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-demo-title"
          >
            <h2 id="reset-demo-title">Reset demo data?</h2>
            <p>
              This replaces saved demo data with the original sample shows and
              accounts.
            </p>
            <button className="danger-button" onClick={confirmResetData}>
              Confirm reset
            </button>
            <button
              className="secondary-button"
              onClick={() => setConfirmReset(false)}
            >
              Keep demo data
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
