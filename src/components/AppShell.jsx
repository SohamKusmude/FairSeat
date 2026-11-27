import { Component, useCallback, useEffect, useRef, useState } from "react";
import {
  Link,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  CalendarDays,
  Moon,
  Settings as SettingsIcon,
  Sun,
  Ticket,
} from "lucide-react";
import {
  DEMO_STORAGE_KEY as DATA_KEY,
  loadDemoData,
  resetDemoData,
  saveDemoData,
} from "../services/demoStore";
import {
  getActiveHold,
  processExpiredReservations,
  releaseHold,
} from "../utils/reservations";
import { Auth, Forgot, Reset } from "../pages/AuthPages";
import {
  Booking,
  Checkout,
  Home,
  SeatMap,
  TicketDetail,
  Tickets,
} from "../pages/CustomerPages";
import {
  Organiser,
  OrganiserGuard,
  EventEditor,
  CheckIn,
} from "../pages/OrganiserPages";
import { Policy, Settings } from "../pages/SettingsPage";
import { NotFound } from "../pages/NotFound";

function useData() {
  const [data, setData] = useState(loadDemoData);
  const dataRef = useRef(data);
  useEffect(() => {
    const setCurrentData = (next) => {
      dataRef.current = next;
      setData(next);
    };
    const custom = (event) => setCurrentData(event.detail || loadDemoData());
    const storage = (event) => {
      if (event.key === DATA_KEY) setCurrentData(loadDemoData());
    };
    window.addEventListener("fairseat-data", custom);
    window.addEventListener("storage", storage);
    return () => {
      window.removeEventListener("fairseat-data", custom);
      window.removeEventListener("storage", storage);
    };
  }, []);
  const update = async (updater) => {
    const next = updater(structuredClone(dataRef.current));
    await saveDemoData(next);
    dataRef.current = next;
    setData(next);
  };
  const processExpirations = useCallback(async () => {
    const result = processExpiredReservations(dataRef.current);
    if (!result.changed) return false;
    await saveDemoData(result.data);
    dataRef.current = result.data;
    setData(result.data);
    return true;
  }, []);
  return [data, update, processExpirations];
}

function useTheme() {
  const [choice, setChoice] = useState(() => {
    try {
      return localStorage.getItem("theme") || "system";
    } catch {
      return "system";
    }
  });
  const [systemDark, setSystemDark] = useState(
    () => matchMedia("(prefers-color-scheme: dark)").matches,
  );
  const appliedTheme =
    choice === "system" ? (systemDark ? "dark" : "light") : choice;

  useEffect(() => {
    const preference = matchMedia("(prefers-color-scheme: dark)");
    const updateSystemTheme = (event) => setSystemDark(event.matches);
    preference.addEventListener("change", updateSystemTheme);
    return () => preference.removeEventListener("change", updateSystemTheme);
  }, []);

  useEffect(() => {
    if (choice === "system") {
      try {
        localStorage.removeItem("theme");
      } catch {}
    } else {
      try {
        localStorage.setItem("theme", choice);
      } catch {}
    }
    document.documentElement.dataset.theme = appliedTheme;
  }, [choice, appliedTheme]);
  return [choice, setChoice, appliedTheme];
}

class RouteErrorBoundary extends Component {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    console.error("Page rendering failed", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="page empty-state error-fallback">
          <h1>Something went wrong</h1>
          <Link className="primary-button" to="/">
            Go home
          </Link>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function AppShell() {
  const [data, update, processExpirations] = useData();
  const [choice, setChoice, appliedTheme] = useTheme();
  const [menu, setMenu] = useState(false);
  const [reservationError, setReservationError] = useState("");
  const menuRef = useRef(null);
  const processExpirationsRef = useRef(processExpirations);
  const processingRef = useRef(false);
  const location = useLocation();
  const navigate = useNavigate();
  const account = data.accounts.find(
    (item) => item.id === data.session?.accountId,
  );
  const activeHold = account ? getActiveHold(data, account.id) : null;
  useEffect(() => setMenu(false), [location.pathname]);
  useEffect(() => {
    let mounted = true;
    const process = async () => {
      if (processingRef.current) return;
      processingRef.current = true;
      try {
        await processExpirationsRef.current();
        if (mounted) setReservationError("");
      } catch (error) {
        const detail = error instanceof Error ? error.message : "Unknown error";
        if (mounted)
          setReservationError(`Reservations could not be updated: ${detail}`);
      } finally {
        processingRef.current = false;
      }
    };
    void process();
    const timer = setInterval(() => {
      void process();
    }, 1000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    const outside = (event) => {
      if (!menuRef.current?.contains(event.target)) setMenu(false);
    };
    const escape = (event) => {
      if (event.key === "Escape") setMenu(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  const toggleTheme = () =>
    setChoice(appliedTheme === "dark" ? "light" : "dark");
  return (
    <div className="app-shell">
      <header className="shared-header">
        <Link className="brand-link" to="/" aria-label="FairSeat home">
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
        <nav className="desktop-nav">
          <Link to="/">Events</Link>
          <Link to="/tickets">My tickets</Link>
          <Link to="/settings">Settings</Link>
          {account?.role === "organiser" && (
            <Link to="/organiser">Organiser</Link>
          )}
        </nav>
        <button
          className="icon-button"
          onClick={toggleTheme}
          aria-label={
            appliedTheme === "dark"
              ? "Switch to light mode"
              : "Switch to dark mode"
          }
        >
          {appliedTheme === "dark" ? <Sun size={19} /> : <Moon size={19} />}
        </button>
        {account ? (
          <div className="account-menu" ref={menuRef}>
            <button
              className="avatar"
              onClick={() => setMenu((value) => !value)}
              aria-expanded={menu}
              aria-label="Open account menu"
            >
              {account.name
                .split(" ")
                .map((part) => part[0])
                .join("")
                .slice(0, 2)
                .toUpperCase()}
            </button>
            {menu && (
              <div className="account-popover">
                <strong>{account.name}</strong>
                <Link to="/tickets">My tickets</Link>
                <Link to="/settings">Settings</Link>
                {account.role === "organiser" && (
                  <Link to="/organiser">Organiser</Link>
                )}
                <button
                  onClick={async () => {
                    await update((draft) => {
                      draft.session = null;
                      return draft;
                    });
                    navigate("/");
                  }}
                >
                  Sign out
                </button>
              </div>
            )}
          </div>
        ) : (
          <Link className="signin-link" to="/signin">
            Sign in
          </Link>
        )}
      </header>
      {account && activeHold && (
        <div className="resume-banner" role="status">
          <span>Seats are held for checkout.</span>
          <Link to={`/checkout/${activeHold.id}`}>Resume checkout</Link>
          <button
            className="text-button"
            onClick={async () => {
              try {
                await update((draft) => releaseHold(draft, activeHold.id));
              } catch (error) {
                const detail =
                  error instanceof Error ? error.message : "Unknown error";
                setReservationError(`Seats could not be released: ${detail}`);
              }
            }}
          >
            Release seats
          </button>
        </div>
      )}
      {reservationError && (
        <div className="error-banner app-system-error" role="alert">
          {reservationError}
        </div>
      )}
      <main>
        <RouteErrorBoundary key={`${location.pathname}${location.search}`}>
          <Routes>
            <Route path="/" element={<Home data={data} />} />
            <Route
              path="/events/:id"
              element={
                <SeatMap data={data} update={update} account={account} />
              }
            />
            <Route
              path="/checkout/:holdId"
              element={
                <Checkout data={data} update={update} account={account} />
              }
            />
            <Route
              path="/booking/:id"
              element={<Booking data={data} account={account} />}
            />
            <Route
              path="/tickets"
              element={
                <Tickets data={data} update={update} account={account} />
              }
            />
            <Route
              path="/tickets/:id"
              element={
                <TicketDetail data={data} update={update} account={account} />
              }
            />
            <Route
              path="/settings"
              element={
                <Settings
                  data={data}
                  update={update}
                  account={account}
                  choice={choice}
                  setChoice={setChoice}
                />
              }
            />
            <Route
              path="/signin"
              element={<Auth data={data} update={update} mode="signin" />}
            />
            <Route
              path="/register"
              element={<Auth data={data} update={update} mode="register" />}
            />
            <Route
              path="/forgot-password"
              element={<Forgot update={update} />}
            />
            <Route
              path="/reset-password"
              element={<Reset data={data} update={update} />}
            />
            <Route
              path="/help"
              element={<Policy type="help" reset={() => resetDemoData()} />}
            />
            <Route path="/terms" element={<Policy type="terms" />} />
            <Route path="/privacy" element={<Policy type="privacy" />} />
            <Route path="/refund-rules" element={<Policy type="refund" />} />
            <Route
              path="/organiser"
              element={
                <OrganiserGuard account={account}>
                  <Organiser data={data} update={update} account={account} />
                </OrganiserGuard>
              }
            />
            <Route
              path="/organiser/events/new"
              element={
                <OrganiserGuard account={account}>
                  <EventEditor data={data} update={update} account={account} />
                </OrganiserGuard>
              }
            />
            <Route
              path="/organiser/events/:id"
              element={
                <OrganiserGuard account={account}>
                  <EventEditor data={data} update={update} account={account} />
                </OrganiserGuard>
              }
            />
            <Route
              path="/organiser/checkin"
              element={
                <OrganiserGuard account={account}>
                  <CheckIn data={data} update={update} account={account} />
                </OrganiserGuard>
              }
            />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </RouteErrorBoundary>
      </main>
      <nav className="mobile-nav" aria-label="Primary navigation">
        <Link to="/" className={location.pathname === "/" ? "active" : ""}>
          <CalendarDays size={20} />
          <span>Events</span>
        </Link>
        <Link
          to="/tickets"
          className={location.pathname.startsWith("/tickets") ? "active" : ""}
        >
          <Ticket size={20} />
          <span>My tickets</span>
        </Link>
        <Link
          to="/settings"
          className={location.pathname === "/settings" ? "active" : ""}
        >
          <SettingsIcon size={20} />
          <span>Settings</span>
        </Link>
      </nav>
      <footer className="page-footer">
        Demo data: these shows are not real
      </footer>
    </div>
  );
}
