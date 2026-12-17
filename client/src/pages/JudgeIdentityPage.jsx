import PageFrame from "../components/PageFrame.jsx";

function JudgeIdentityPage({ user }) {
  return (
    <PageFrame
      eyebrow="Judge account"
      title="Your account identity"
      description="Your judge account is active. No organizer or administration tools are available here."
    >
      <div className="content-card judge-identity-card">
        <p>
          <strong>Name</strong>
          <span>{user.name}</span>
        </p>
        <p>
          <strong>Email</strong>
          <span>{user.email}</span>
        </p>
        <p>
          <strong>Role</strong>
          <span>Judge</span>
        </p>
      </div>
    </PageFrame>
  );
}

export default JudgeIdentityPage;
