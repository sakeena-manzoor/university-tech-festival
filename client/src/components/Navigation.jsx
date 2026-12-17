import { useState } from "react";

const roleLinks = {
  guest: [
    { href: "/", label: "Home" },
    { href: "/events", label: "Events" },
    { href: "/signin", label: "Sign in" },
    { href: "/register", label: "Register", className: "nav-cta" }
  ],
  participant: [
    { href: "/", label: "Home" },
    { href: "/events", label: "Events" },
    { href: "/participant/dashboard", label: "My dashboard" },
    { href: "/profile", label: "My profile" }
  ],
  organizer: [
    { href: "/", label: "Home" },
    { href: "/events", label: "Events" },
    { href: "/organizer/dashboard", label: "Dashboard" },
    { href: "/organizer/events", label: "Manage events" }
  ],
  judge: [
    { href: "/", label: "Home" },
    { href: "/events", label: "Events" }
  ],
  admin: [
    { href: "/", label: "Home" },
    { href: "/events", label: "Events" },
    { href: "/admin/dashboard", label: "Dashboard" },
    { href: "/admin/users", label: "Users" }
  ]
};

const isActiveLink = (href, currentPath) => {
  if (href === "/") return currentPath === "/";
  if (href === "/events") return currentPath.startsWith("/events");
  return currentPath === href;
};

function Navigation({ currentPath, user, onNavigate, onSignOut }) {
  const [isOpen, setIsOpen] = useState(false);
  const role = user?.role ?? "guest";
  const links = roleLinks[role] ?? roleLinks.guest;

  const handleLinkClick = (event, href) => {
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
    setIsOpen(false);
    onNavigate(href);
  };

  return (
    <div className="navigation-wrap">
      <button
        className="nav-toggle"
        type="button"
        aria-label={isOpen ? "Close navigation" : "Open navigation"}
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
      >
        <span />
        <span />
        <span />
      </button>

      <div className={`navigation-panel${isOpen ? " is-open" : ""}`}>
        <nav className="primary-nav" aria-label="Main navigation">
          {links.map((link) => (
            <a
              key={link.href}
              className={[
                "nav-link",
                isActiveLink(link.href, currentPath) ? "is-active" : "",
                link.className || ""
              ]
                .filter(Boolean)
                .join(" ")}
              href={link.href}
              onClick={(event) => handleLinkClick(event, link.href)}
            >
              {link.label}
            </a>
          ))}
        </nav>

        {user && (
          <div className="nav-session">
            <span className="nav-user" title={user.email}>
              {user.name}
            </span>
            <button
              className="nav-link nav-signout"
              type="button"
              onClick={() => {
                setIsOpen(false);
                onSignOut();
              }}
            >
              Sign out
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default Navigation;
