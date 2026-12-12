"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/components/AuthProvider";

const navigation = [
  { href: "/dashboard", label: "Overview" },
  { href: "/dashboard/crops", label: "Crops" },
  { href: "/dashboard/irrigation", label: "Water" },
  { href: "/dashboard/monitoring", label: "Monitoring" },
  { href: "/dashboard/farms", label: "My plots" },
];

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { clearToken, setToken, status, user } = useAuth();
  const [draft, setDraft] = useState("");

  function connect(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setToken(draft);
    setDraft("");
  }

  const connectionLabel =
    status === "connected"
      ? `${user?.role === "manager" ? "Manager" : "Farmer"} access`
      : status === "checking"
        ? "Checking API…"
        : status === "invalid"
          ? "Token rejected"
          : status === "unavailable"
            ? "API unavailable"
            : "Connect API";

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header-inner">
          <Link className="brand-lockup" href="/">
            <img src="/figma/logo-mark.svg" width="28" height="28" alt="" />
            <span className="font-display">DZAgri</span>
          </Link>
          <nav className="app-navigation" aria-label="Main navigation">
            {navigation.map(({ href, label }) => {
              const active =
                pathname === href ||
                (href !== "/dashboard" && pathname.startsWith(`${href}/`));
              return (
                <Link
                  aria-current={active ? "page" : undefined}
                  className={`app-nav-link${active ? " app-nav-link-active" : ""}`}
                  href={href}
                  key={href}
                >
                  {label}
                </Link>
              );
            })}
          </nav>
          <div className="header-controls">
            <span className="language-label">EN</span>
            <details className="credential-menu">
              <summary
                className={`connection-indicator connection-${status}`}
                title="API credentials are held only for this browser session"
              >
                <span className="connection-dot" aria-hidden="true" />
                <span>{connectionLabel}</span>
              </summary>
              <div className="credential-popover">
                <p className="credential-title font-display">Backend access</p>
                <p className="credential-help">
                  Paste a bearer credential issued by your DZAgri administrator.
                  It stays in this browser session and is never built into the app.
                </p>
                {status === "connected" ? (
                  <div className="credential-connected">
                    <p>
                      Signed in as <strong>{user?.name}</strong> · {user?.role}
                    </p>
                    <button className="button button-secondary" onClick={clearToken} type="button">
                      Disconnect
                    </button>
                  </div>
                ) : (
                  <form className="credential-form" onSubmit={connect}>
                    <label className="field-label" htmlFor="api-token">
                      API credential
                    </label>
                    <input
                      autoComplete="off"
                      className="input-control"
                      id="api-token"
                      onChange={(event) => setDraft(event.target.value)}
                      placeholder="Paste credential"
                      type="password"
                      value={draft}
                    />
                    {status === "invalid" ? (
                      <p className="form-error">
                        The credential was rejected. Verify it with your administrator.
                      </p>
                    ) : status === "unavailable" ? (
                      <p className="form-error">
                        Could not reach the API. Check the backend connection and try again.
                      </p>
                    ) : null}
                    <button className="button button-primary" disabled={!draft.trim()} type="submit">
                      Connect
                    </button>
                  </form>
                )}
              </div>
            </details>
          </div>
        </div>
      </header>
      <main className="app-main">{children}</main>
      <footer className="app-footer">
        Values are estimates based on recorded inputs. Water allocation is a
        simulation, not an official decision.
      </footer>
    </div>
  );
}
