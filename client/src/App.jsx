import { useEffect, useState } from "react";
import AppShell from "./components/AppShell.jsx";
import PageFrame from "./components/PageFrame.jsx";
import {
  apiRequest,
  AUTH_TOKEN_KEY,
  getStoredToken
} from "./api.js";
import { resolveRoute } from "./routes.js";
import "./App.css";

const getCurrentPath = () => window.location.pathname;

const roleLandingPaths = {
  participant: "/participant/dashboard",
  organizer: "/organizer/dashboard",
  admin: "/admin/dashboard",
  judge: "/workspace"
};

function App() {
  const [pathname, setPathname] = useState(getCurrentPath);
  const [token, setToken] = useState(() => getStoredToken());
  const [user, setUser] = useState(null);
  const [isRestoringSession, setIsRestoringSession] = useState(() =>
    Boolean(getStoredToken())
  );
  const [sessionNotice, setSessionNotice] = useState("");
  const route = resolveRoute(pathname);

  useEffect(() => {
    const handlePopState = () => setPathname(getCurrentPath());
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    document.title = "University Technology Festival";
  }, []);

  useEffect(() => {
    if (!token) {
      return undefined;
    }

    const controller = new AbortController();
    let isActive = true;

    apiRequest("/api/auth/me", { token, signal: controller.signal })
      .then((response) => {
        if (!response.user) {
          throw new Error("The API did not return the signed-in user.");
        }
        if (!isActive) return;
        setUser(response.user);
        setSessionNotice("");
      })
      .catch((error) => {
        if (!isActive || error.name === "AbortError") return;
        setUser(null);
        if (error.status === 401) {
          window.localStorage.removeItem(AUTH_TOKEN_KEY);
          setToken(null);
          setSessionNotice("Your session expired. Please sign in again.");
        } else {
          setSessionNotice(error.message);
        }
      })
      .finally(() => {
        if (isActive) setIsRestoringSession(false);
      });

    return () => {
      isActive = false;
      controller.abort();
    };
  }, [token]);

  const navigate = (path) => {
    if (path !== window.location.pathname) {
      window.history.pushState({}, "", path);
    }
    setPathname(path);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSignIn = async (credentials) => {
    const response = await apiRequest("/api/auth/signin", {
      method: "POST",
      body: credentials,
      token: null
    });
    const landingPath = roleLandingPaths[response.user?.role];

    if (!response.token || !response.user || !landingPath) {
      throw new Error("The API returned an incomplete sign-in response.");
    }

    window.localStorage.setItem(AUTH_TOKEN_KEY, response.token);
    setIsRestoringSession(true);
    setToken(response.token);
    setUser(response.user);
    setSessionNotice("");
    navigate(landingPath);
  };

  const handleRegister = async (details) => {
    const response = await apiRequest("/api/auth/register", {
      method: "POST",
      body: details,
      token: null
    });

    if (!response.user) {
      throw new Error("The API did not confirm participant registration.");
    }
  };

  const handleSignOut = () => {
    window.localStorage.removeItem(AUTH_TOKEN_KEY);
    setToken(null);
    setUser(null);
    setSessionNotice("");
    navigate("/");
  };

  const View = route?.component;
  const canViewRoute =
    route && (!route.roles || route.roles.includes(user?.role));

  return (
    <AppShell
      currentPath={pathname}
      user={user}
      sessionNotice={sessionNotice}
      onNavigate={navigate}
      onSignOut={handleSignOut}
    >
      {isRestoringSession ? (
        <PageFrame
          eyebrow="Account"
          title="Restoring your session"
          description="Checking your signed-in account."
        />
      ) : !route ? (
        <PageFrame
          eyebrow="404 · Page not found"
          title="That page isn't here"
          description="Choose a view from the navigation to continue."
        >
          <button className="button button-primary" onClick={() => navigate("/")}>
            Return home
          </button>
        </PageFrame>
      ) : !canViewRoute ? (
        <PageFrame
          eyebrow="Account access"
          title="Sign in to continue"
          description="Sign in with an account that can access this page."
        >
          <button
            className="button button-primary"
            onClick={() => navigate("/signin")}
          >
            Go to sign in
          </button>
        </PageFrame>
      ) : (
        <View key={pathname}
          code={route.params?.code}
          navigate={navigate}
          user={user}
          onUserUpdate={setUser}
          onSignIn={handleSignIn}
          onRegister={handleRegister}
        />
      )}
    </AppShell>
  );
}

export default App;
