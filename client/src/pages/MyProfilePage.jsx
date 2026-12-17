import { useEffect, useState } from "react";
import PageFrame from "../components/PageFrame.jsx";
import { apiRequest, getApiErrorMessage } from "../api.js";

function MyProfilePage({ onUserUpdate }) {
  const [profile, setProfile] = useState(null);
  const [formData, setFormData] = useState({ name: "", university: "" });
  const [status, setStatus] = useState("loading");
  const [message, setMessage] = useState("");
  const [isSuccess, setIsSuccess] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    apiRequest("/api/auth/me", { signal: controller.signal })
      .then((response) => {
        if (!response.user) {
          throw new Error("The API did not return your profile.");
        }
        setProfile(response.user);
        setFormData({
          name: response.user.name || "",
          university: response.user.university || ""
        });
        setStatus("success");
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
        setStatus("error");
        setMessage(getApiErrorMessage(error));
      });

    return () => controller.abort();
  }, []);

  const updateField = (event) => {
    const { name, value } = event.target;
    setFormData((current) => ({ ...current, [name]: value }));
    setMessage("");
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setMessage("");
    setIsSuccess(false);

    const name = formData.name.trim();
    const university = formData.university.trim();
    if (!name || !university) {
      setMessage("Name and university are required.");
      return;
    }

    setIsSaving(true);
    try {
      const response = await apiRequest("/api/auth/me", {
        method: "PATCH",
        body: { name, university }
      });
      if (!response.user) {
        throw new Error("The API did not return the updated profile.");
      }

      setProfile(response.user);
      setFormData({
        name: response.user.name || "",
        university: response.user.university || ""
      });
      onUserUpdate(response.user);
      setMessage("Your profile has been updated.");
      setIsSuccess(true);
    } catch (error) {
      setMessage(getApiErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <PageFrame
      eyebrow="Participant account"
      title="My profile"
      description="Update your name or university. Email and division are read-only."
    >
      {status === "loading" && (
        <div className="empty-state" role="status">
          Loading your profile...
        </div>
      )}

      {status === "error" && (
        <div className="empty-state catalog-error" role="alert">
          <strong>Could not load your profile</strong>
          <span>{message}</span>
        </div>
      )}

      {status === "success" && profile && (
        <form className="form-card form-stack" onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="profile-name">Full name</label>
            <input
              id="profile-name"
              name="name"
              type="text"
              autoComplete="name"
              value={formData.name}
              onChange={updateField}
              disabled={isSaving}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="profile-email">Email address</label>
            <input
              id="profile-email"
              type="email"
              value={profile.email || ""}
              readOnly
            />
          </div>
          <div className="field">
            <label htmlFor="profile-university">University</label>
            <input
              id="profile-university"
              name="university"
              type="text"
              autoComplete="organization"
              value={formData.university}
              onChange={updateField}
              disabled={isSaving}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="profile-division">Division</label>
            <input
              id="profile-division"
              type="text"
              value={profile.division || ""}
              readOnly
            />
          </div>
          <button
            className="button button-primary"
            type="submit"
            disabled={isSaving}
          >
            {isSaving ? "Saving profile..." : "Save profile"}
          </button>
          {message && (
            <p
              className={`form-note${isSuccess ? "" : " form-note-error"}`}
              role={isSuccess ? "status" : "alert"}
            >
              {message}
            </p>
          )}
        </form>
      )}
    </PageFrame>
  );
}

export default MyProfilePage;
