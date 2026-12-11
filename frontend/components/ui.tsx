import type { ReactNode } from "react";

export function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <h1 className="font-display">{title}</h1>
        {description ? <p className="page-description">{description}</p> : null}
      </div>
      {action ? <div className="page-heading-action">{action}</div> : null}
    </header>
  );
}

export function Message({
  tone = "info",
  children,
}: {
  tone?: "info" | "error" | "success" | "warning";
  children: ReactNode;
}) {
  return (
    <p className={`message message-${tone}`} role={tone === "error" ? "alert" : "status"}>
      {children}
    </p>
  );
}

export function MetricStrip({
  items,
}: {
  items: Array<{ label: string; value: string; note?: string; tone?: "olive" }>;
}) {
  return (
    <section className="metric-strip" aria-label="Summary">
      {items.map((item) => (
        <div className="metric" key={item.label}>
          <p>{item.label}</p>
          <strong className={`font-display ${item.tone === "olive" ? "text-olive" : ""}`}>
            {item.value}
          </strong>
          {item.note ? <span>{item.note}</span> : null}
        </div>
      ))}
    </section>
  );
}

export function SectionHeading({
  title,
  action,
}: {
  title: string;
  action?: ReactNode;
}) {
  return (
    <div className="section-heading">
      <h2 className="font-display">{title}</h2>
      {action}
    </div>
  );
}

export function LoadingState({ label = "Loading data…" }: { label?: string }) {
  return (
    <div className="loading-state" role="status">
      <span className="loading-dot" aria-hidden="true" />
      {label}
    </div>
  );
}

export function EmptyState({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="empty-state">
      <h3 className="font-display">{title}</h3>
      <p>{children}</p>
    </div>
  );
}
