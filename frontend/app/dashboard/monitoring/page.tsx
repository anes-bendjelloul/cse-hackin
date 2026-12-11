import { EmptyState, PageHeading, SectionHeading } from "@/components/ui";

export default function MonitoringPage() {
  return (
    <>
      <PageHeading
        eyebrow="Field intelligence"
        title="Vegetation monitoring"
        description="Satellite vegetation monitoring will be available when validated imagery and NDVI services are connected."
      />
      <div className="dashboard-columns">
        <section>
          <SectionHeading title="Plot imagery" />
          <div className="monitoring-placeholder" aria-label="Satellite imagery area under development">
            <span className="monitoring-placeholder-mark" aria-hidden="true">DZ</span>
            <p>Imagery workspace</p>
            <span>Map and plot overlays are not connected yet</span>
          </div>
        </section>
        <section>
          <SectionHeading title="Vegetation index history" />
          <div className="monitoring-placeholder monitoring-chart-placeholder" aria-label="NDVI chart area under development">
            <p>Time-series chart</p>
            <span>No satellite measurements are displayed</span>
          </div>
        </section>
      </div>
      <EmptyState title="Coming soon">
        The backend monitoring endpoint currently returns demonstration data,
        not satellite-derived NDVI. This page intentionally does not display
        those values as live measurements.
      </EmptyState>
    </>
  );
}
