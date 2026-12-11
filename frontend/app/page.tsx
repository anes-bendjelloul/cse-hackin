import Image from "next/image";
import Link from "next/link";

const capabilities = [
  {
    title: "Explore your land",
    description:
      "Keep registered plots and their recorded location and crop details together.",
    href: "/dashboard/farms",
    label: "View my plots",
  },
  {
    title: "Compare crops",
    description:
      "Review rule-based crop assessments and the input assumptions behind them.",
    href: "/dashboard/crops",
    label: "Open crop planning",
  },
  {
    title: "Plan water",
    description:
      "Review daily demand and prepare a water allocation with the backend optimizer.",
    href: "/dashboard/irrigation",
    label: "Open water planning",
  },
];

export default function HomePage() {
  return (
    <main>
      <header className="site-header">
        <div className="site-header-inner">
          <Link className="brand-lockup" href="/">
            <Image src="/figma/logo-mark.svg" width={32} height={32} alt="" />
            <span className="font-display">DZAgri</span>
          </Link>
          <nav className="site-nav" aria-label="Landing page navigation">
            <a href="#features">Features</a>
            <a href="#how-it-works">How it works</a>
            <Link href="/dashboard/farms">My plots</Link>
          </nav>
          <Link className="button button-primary" href="/dashboard">
            Open dashboard
          </Link>
        </div>
      </header>

      <section className="site-section site-hero">
        <div>
          <p className="eyebrow">Sustainable agriculture · Algeria</p>
          <h1 className="font-display">Grow the right crop. Use less water.</h1>
          <p className="site-hero-copy">
            DZAgri brings plot records, crop planning and daily water allocation
            into one workspace for farmers and regional water managers.
          </p>
          <div className="form-actions">
            <Link className="button button-primary" href="/dashboard/farms">
              Explore your plots
            </Link>
            <Link className="inline-link" href="/dashboard/irrigation">
              See water planning
            </Link>
          </div>
          <p className="field-hint">
            Connect using a credential issued by your DZAgri administrator.
            Calculations use recorded inputs and are not official decisions.
          </p>
        </div>
        <div className="site-hero-photo">
          <Image
            alt="Algerian agricultural field with drip irrigation between crop rows"
            className="rounded-sm"
            fill
            priority
            sizes="(max-width: 850px) 100vw, 55vw"
            src="/figma/landing-farm.png"
          />
        </div>
      </section>

      <section className="site-section" id="features">
        <h2 className="font-display">What you can do with DZAgri</h2>
        <p className="site-section-lead">
          Practical tools for reviewing plot conditions, crop suitability and
          daily water inputs. Availability depends on your account and the data
          recorded for each plot.
        </p>
        <div className="feature-grid">
          {capabilities.map((feature) => (
            <article className="feature-item" key={feature.title}>
              <h3 className="font-display">{feature.title}</h3>
              <p>{feature.description}</p>
              <Link className="inline-link" href={feature.href}>
                {feature.label}
              </Link>
            </article>
          ))}
        </div>
      </section>

      <section className="site-section">
        <h2 className="font-display">Made for two kinds of users</h2>
        <p className="site-section-lead">
          Your API credential sets your role and permissions. DZAgri does not
          provide a password or account-recovery flow.
        </p>
        <div className="role-grid">
          <article className="role-card">
            <Image
              alt=""
              fill
              sizes="(max-width: 600px) 100vw, 50vw"
              src="/figma/farmer-card.png"
            />
            <div>
              <h3 className="font-display">For farmers</h3>
              <p>
                Review your plots, compare crop assessments and see published
                water quotas.
              </p>
              <Link className="button button-light" href="/dashboard/farms">
                Open the farmer workspace
              </Link>
            </div>
          </article>
          <article className="role-card">
            <Image
              alt=""
              fill
              sizes="(max-width: 600px) 100vw, 50vw"
              src="/figma/manager-card.png"
            />
            <div>
              <h3 className="font-display">For water managers</h3>
              <p>
                Review daily demand, set a pool policy, run the optimizer and
                publish a reviewed allocation.
              </p>
              <Link className="button button-light" href="/dashboard/irrigation">
                Open water management
              </Link>
            </div>
          </article>
        </div>
      </section>

      <section className="site-how" id="how-it-works">
        <div className="site-section">
          <h2 className="font-display">How it works</h2>
          <div className="steps-grid">
            {[
              ["01", "Select your region", "Register plots and add sourced location and soil details."],
              ["02", "Review crop options", "Assess supported crops against the recorded conditions and dates."],
              ["03", "Calculate water demand", "Use dated demand inputs and stored daily policies."],
              ["04", "Publish quotas", "Managers review and publish a backend-calculated allocation."],
            ].map(([number, title, description]) => (
              <article className="step-item" key={number}>
                <strong className="font-display">{number}</strong>
                <h3>{title}</h3>
                <p>{description}</p>
              </article>
            ))}
          </div>
          <div className="site-preview">
            <div>
              <h3 className="font-display">A map-led view of regional conditions</h3>
              <p>
                This image is a design preview with sample values. Live plot
                information appears only when it is returned by your account’s
                backend data.
              </p>
              <Link className="button button-primary" href="/dashboard">
                Start with your workspace
              </Link>
            </div>
            <Image
              alt="Illustrative DZAgri map and regional soil profile design preview"
              height={434}
              src="/figma/map-preview.png"
              width={1280}
            />
          </div>
        </div>
      </section>

      <footer className="site-footer">
        <div className="site-footer-inner">
          <Link className="brand-lockup" href="/">
            <Image src="/figma/logo-mark.svg" width={38} height={38} alt="" />
            <span className="font-display">DZAgri</span>
          </Link>
          <nav className="site-footer-nav" aria-label="Footer navigation">
            <Link href="/dashboard">Dashboard</Link>
            <Link href="/dashboard/farms">My plots</Link>
            <Link href="/dashboard/crops">Crops</Link>
            <Link href="/dashboard/irrigation">Water</Link>
            <Link href="/dashboard/monitoring">Monitoring</Link>
          </nav>
        </div>
      </footer>
    </main>
  );
}
