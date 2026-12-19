import { useEffect, useState } from "react";
import { apiRequest } from "../api.js";
import { formatPakistanDateTime } from "../dateTime.js";
import Navigation from "./Navigation.jsx";

function AppShell({
  children,
  currentPath,
  user,
  sessionNotice,
  onNavigate,
  onSignOut,
}) {
  const [clock, setClock] = useState("");
  const showClock = ["/organizer/dashboard", "/judge"].includes(
    currentPath.replace(/\/$/, ""),
  );
  useEffect(() => {
    if (!showClock) return;
    const controller = new AbortController();
    apiRequest("/api/festival", { signal: controller.signal })
      .then(({ festival }) =>
        setClock(formatPakistanDateTime(festival.festivalClock)),
      )
      .catch((error) => {
        if (!controller.signal.aborted) setClock(error.message);
      });
    return () => controller.abort();
  }, [showClock, currentPath]);
  const handleBrandClick = (event) => {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    event.preventDefault();
    onNavigate("/");
  };

  return (
    <div className="app-shell">
      <header className="site-header">
        <div className="header-inner">
          <a className="brand" href="/" onClick={handleBrandClick}>
            <span className="brand-mark" aria-hidden="true">
              UT
            </span>
            <span className="brand-copy">
              <strong>University Technology</strong>
              <small>Festival · P28</small>
            </span>
          </a>
          <Navigation
            currentPath={currentPath}
            user={user}
            onNavigate={onNavigate}
            onSignOut={onSignOut}
          />
        </div>
      </header>

      <main className="site-main">
        {sessionNotice && (
          <div className="session-notice" role="alert">
            {sessionNotice}
          </div>
        )}
        {user && showClock && (
          <p className="notice-banner">
            Festival clock &middot; {clock || "Loading..."}
          </p>
        )}
        {children}
      </main>

      <footer className="site-footer">
        <div className="footer-inner">
          <strong>University Technology Festival</strong>
          <span>Three days of ideas, innovation and collaboration.</span>
        </div>
      </footer>
    </div>
  );
}

export default AppShell;
