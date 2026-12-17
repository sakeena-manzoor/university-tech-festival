function PageFrame({
  children,
  eyebrow,
  title,
  description,
  className = ""
}) {
  return (
    <section className={`page-frame ${className}`.trim()}>
      {title && (
        <div className="page-heading">
          {eyebrow && <p className="eyebrow">{eyebrow}</p>}
          <h1>{title}</h1>
          {description && <p className="page-description">{description}</p>}
        </div>
      )}
      {children}
    </section>
  );
}

export default PageFrame;
