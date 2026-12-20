import HomePage from "./pages/HomePage.jsx";
import EventsPage from "./pages/EventsPage.jsx";
import EventDetailsPage from "./pages/EventDetailsPage.jsx";
import SignInPage from "./pages/SignInPage.jsx";
import RegisterPage from "./pages/RegisterPage.jsx";
import ParticipantDashboardPage from "./pages/ParticipantDashboardPage.jsx";
import MyProfilePage from "./pages/MyProfilePage.jsx";
import OrganizerDashboardPage from "./pages/OrganizerDashboardPage.jsx";
import ManageEventsPage from "./pages/ManageEventsPage.jsx";
import AdminDashboardPage from "./pages/AdminDashboardPage.jsx";
import UsersPage from "./pages/UsersPage.jsx";
import JudgeIdentityPage from "./pages/JudgeIdentityPage.jsx";

import Program from "./pages/Program.jsx"
export const routes = [
{path:"/program",title:"Program",component:Program},
{path:"/workspace",title:"My festival",roles:["participant","organizer","admin","judge"],component:Program},
  ...["entries","teams","invitations","notifications"].map(path=>({path:"/"+path,title:path,roles:["participant"],component:ParticipantDashboardPage})),
  {path:"/organizer/entries",title:"Entries",roles:["organizer"],component:ParticipantDashboardPage},
  { path: "/", title: "Home", component: HomePage },
  { path: "/events", title: "Events", component: EventsPage },
  {
    path: "/events/:code",
    title: "Event details",
    component: EventDetailsPage
  },
  { path: "/signin", title: "Sign in", component: SignInPage },
  { path: "/register", title: "Register", component: RegisterPage },
  {
    path: "/judge",
    title: "Judge account",
    roles: ["judge"],
    component: JudgeIdentityPage
  },
  {
    path: "/participant/dashboard",
    title: "Participant dashboard",
    roles: ["participant"],
    component: ParticipantDashboardPage
  },
  {
    path: "/profile",
    title: "My profile",
    roles: ["participant"],
    component: MyProfilePage
  },
  {
    path: "/organizer/dashboard",
    title: "Organizer dashboard",
    roles: ["organizer"],
    component: OrganizerDashboardPage
  },
  {
    path: "/organizer/events",
    title: "Manage events",
    roles: ["organizer"],
    component: ManageEventsPage
  },
  {
    path: "/admin/dashboard",
    title: "Admin dashboard",
    roles: ["admin"],
    component: AdminDashboardPage
  },
  {
    path: "/admin/users",
    title: "Users",
    roles: ["admin"],
    component: UsersPage
  }
];

export const resolveRoute = (pathname) => {
  const normalizedPath =
    pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const staticRoute = routes.find((route) => route.path === normalizedPath);
  if (staticRoute) return { ...staticRoute, params: {} };

  const eventMatch = normalizedPath.match(/^\/events\/([^/]+)$/);
  if (eventMatch) {
    let code = eventMatch[1];
    try {
      code = decodeURIComponent(code);
    } catch {
      return null;
    }

    return {
      ...routes.find((route) => route.path === "/events/:code"),
      params: { code }
    };
  }

  return null;
};
