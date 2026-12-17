import { useState } from "react";
import PageFrame from "../components/PageFrame.jsx";
import { getApiErrorMessage } from "../api.js";

function RegisterPage({ navigate, onRegister }) {
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
    university: "",
    division: ""
  });
  const [message, setMessage] = useState("");
  const [isSuccess, setIsSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const updateField = (event) => {
    const { name, value } = event.target;
    setFormData((current) => ({ ...current, [name]: value }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setMessage("");
    setIsSuccess(false);
    setIsSubmitting(true);

    try {
      await onRegister({ ...formData, email: formData.email.trim() });
      setMessage("Your participant account was created. You can now sign in.");
      setIsSuccess(true);
      setFormData({
        name: "",
        email: "",
        password: "",
        university: "",
        division: ""
      });
    } catch (error) {
      setMessage(getApiErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <PageFrame
      eyebrow="Join the community"
      title="Create your account"
      description="Public registration is for festival participants."
    >
      <form className="form-card form-stack" onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="register-name">Full name</label>
          <input
            id="register-name"
            name="name"
            type="text"
            autoComplete="name"
            placeholder="Your name"
            value={formData.name}
            onChange={updateField}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="register-email">Email address</label>
          <input
            id="register-email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@university.edu"
            value={formData.email}
            onChange={updateField}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="register-university">University</label>
          <input
            id="register-university"
            name="university"
            type="text"
            autoComplete="organization"
            placeholder="Your university"
            value={formData.university}
            onChange={updateField}
            required
          />
        </div>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="register-division">Division</label>
            <select
              id="register-division"
              name="division"
              value={formData.division}
              onChange={updateField}
              required
            >
              <option value="" disabled>
                Select division
              </option>
              <option value="A">A</option>
              <option value="B">B</option>
              <option value="C">C</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="register-password">Password</label>
            <input
              id="register-password"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              placeholder="At least 8 characters"
              value={formData.password}
              onChange={updateField}
              required
            />
          </div>
        </div>
        <button
          className="button button-primary"
          type="submit"
          disabled={isSubmitting}
        >
          {isSubmitting ? "Creating account..." : "Create participant account"}
        </button>
        {message && (
          <p
            className={`form-note${isSuccess ? "" : " form-note-error"}`}
            role={isSuccess ? "status" : "alert"}
          >
            {message}
          </p>
        )}
        <p className="form-footnote">
          Already registered?{" "}
          <button
            className="text-button"
            type="button"
            onClick={() => navigate("/signin")}
          >
            Sign in
          </button>
        </p>
      </form>
    </PageFrame>
  );
}

export default RegisterPage;
