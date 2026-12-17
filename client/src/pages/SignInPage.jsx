import { useState } from "react";
import PageFrame from "../components/PageFrame.jsx";
import { getApiErrorMessage } from "../api.js";

function SignInPage({ navigate, onSignIn }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMessage("");
    setIsSubmitting(true);

    try {
      await onSignIn({ email: email.trim(), password });
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <PageFrame
      eyebrow="Welcome back"
      title="Sign in"
      description="Access your festival account and role-specific tools."
    >
      <form className="form-card form-stack" onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="signin-email">Email address</label>
          <input
            id="signin-email"
            type="email"
            autoComplete="email"
            placeholder="you@university.edu"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="signin-password">Password</label>
          <input
            id="signin-password"
            type="password"
            autoComplete="current-password"
            placeholder="Your password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </div>
        <button
          className="button button-primary"
          type="submit"
          disabled={isSubmitting}
        >
          {isSubmitting ? "Signing in..." : "Sign in"}
        </button>
        {errorMessage && (
          <p className="form-note form-note-error" role="alert">
            {errorMessage}
          </p>
        )}
        <p className="form-footnote">
          New to the festival?{" "}
          <button
            className="text-button"
            type="button"
            onClick={() => navigate("/register")}
          >
            Create a participant account
          </button>
        </p>
      </form>
    </PageFrame>
  );
}

export default SignInPage;
