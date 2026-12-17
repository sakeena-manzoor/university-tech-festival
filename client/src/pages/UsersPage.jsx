import { useEffect, useState } from "react";
import PageFrame from "../components/PageFrame";
import { apiRequest, getApiErrorMessage } from "../api";

const initialForm = {
  name: "",
  email: "",
  password: "",
  role: "organizer"
};

const roleOptions = [
  { value: "", label: "All roles" },
  { value: "participant", label: "Participant" },
  { value: "organizer", label: "Organizer" },
  { value: "judge", label: "Judge" },
  { value: "admin", label: "Admin" }
];

function UsersPage() {
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("loading");
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(initialForm);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (role) params.set("role", role);
    const query = params.toString();
    const endpoint = query ? `/api/admin/users?${query}` : "/api/admin/users";

    apiRequest(endpoint, { signal: controller.signal })
      .then((response) => {
        if (!Array.isArray(response.users)) {
          throw new Error("The admin users response is invalid.");
        }
        setUsers(response.users);
        setStatus("success");
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
        setErrorMessage(getApiErrorMessage(error));
        setStatus("error");
      });

    return () => controller.abort();
  }, [search, role, refreshKey]);

  const updateForm = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  };

  const updateSearch = (event) => {
    setSearch(event.target.value);
    setStatus("loading");
    setErrorMessage("");
  };

  const updateRole = (event) => {
    setRole(event.target.value);
    setStatus("loading");
    setErrorMessage("");
  };

  const handleCreateUser = async (event) => {
    event.preventDefault();
    setIsSubmitting(true);
    setNotice(null);

    try {
      await apiRequest("/api/admin/users", {
        method: "POST",
        body: {
          name: form.name.trim(),
          email: form.email.trim(),
          password: form.password,
          role: form.role
        }
      });
      setNotice({
        type: "success",
        message: `${form.role === "organizer" ? "Organizer" : "Judge"} account created successfully.`
      });
      setForm(initialForm);
      setFormOpen(false);
      setStatus("loading");
      setErrorMessage("");
      setRefreshKey((key) => key + 1);
    } catch (error) {
      setNotice({ type: "error", message: getApiErrorMessage(error) });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <PageFrame
      eyebrow="Administration"
      title="Users"
      description="Search festival accounts and create organizer or judge access."
    >
      <section className="section-block">
        <div className="section-heading users-toolbar-heading">
          <div>
            <h2>Festival accounts</h2>
            <p>Account passwords are never displayed here.</p>
          </div>
          <button
            className="button button-primary"
            type="button"
            onClick={() => {
              setNotice(null);
              setFormOpen((isOpen) => !isOpen);
            }}
          >
            Create User
          </button>
        </div>

        {notice && (
          <p className={`form-message ${notice.type}`} role="status">
            {notice.message}
          </p>
        )}

        {formOpen && (
          <form className="form-card admin-user-form" onSubmit={handleCreateUser}>
            <div className="form-grid">
              <label className="form-field">
                <span>Full name</span>
                <input
                  autoComplete="name"
                  name="name"
                  onChange={updateForm}
                  required
                  value={form.name}
                />
              </label>
              <label className="form-field">
                <span>Email address</span>
                <input
                  autoComplete="email"
                  name="email"
                  onChange={updateForm}
                  required
                  type="email"
                  value={form.email}
                />
              </label>
              <label className="form-field">
                <span>Password</span>
                <input
                  autoComplete="new-password"
                  minLength={8}
                  name="password"
                  onChange={updateForm}
                  required
                  type="password"
                  value={form.password}
                />
              </label>
              <label className="form-field">
                <span>Account role</span>
                <select name="role" onChange={updateForm} value={form.role}>
                  <option value="organizer">Organizer</option>
                  <option value="judge">Judge</option>
                </select>
              </label>
            </div>
            <div className="form-actions">
              <button
                className="button button-primary"
                disabled={isSubmitting}
                type="submit"
              >
                {isSubmitting ? "Creating..." : "Create User"}
              </button>
              <button
                className="button button-secondary"
                disabled={isSubmitting}
                onClick={() => {
                  setForm(initialForm);
                  setFormOpen(false);
                }}
                type="button"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        <div className="toolbar users-filter-toolbar">
          <label className="form-field">
            <span>Search by name or email</span>
            <input
              onChange={updateSearch}
              placeholder="Search users"
              type="search"
              value={search}
            />
          </label>
          <label className="form-field">
            <span>Filter by role</span>
            <select onChange={updateRole} value={role}>
              {roleOptions.map((option) => (
                <option key={option.value || "all"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {status === "loading" && (
          <p className="empty-state" role="status">Loading users...</p>
        )}
        {status === "error" && (
          <p className="form-message error" role="alert">{errorMessage}</p>
        )}
        {status === "success" && users.length === 0 && (
          <p className="empty-state">No users match these filters.</p>
        )}
        {status === "success" && users.length > 0 && (
          <div className="table-card">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>University</th>
                  <th>Division</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td>{user.name}</td>
                    <td>{user.email}</td>
                    <td>
                      <span className={`status-pill role-${user.role}`}>
                        {user.role}
                      </span>
                    </td>
                    <td>{user.university || "—"}</td>
                    <td>{user.division || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </PageFrame>
  );
}

export default UsersPage;
