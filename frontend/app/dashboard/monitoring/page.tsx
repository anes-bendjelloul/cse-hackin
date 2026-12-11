import { PageHeader } from "@/components/PageHeader";

export default function MonitoringPage() {
  return (
    <>
      <PageHeader
        title="Vegetation monitoring"
        description="A placeholder for future regional and satellite monitoring."
      />
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <p className="text-sm font-medium text-forest">Not active yet</p>
        <p className="mt-2 text-slate-600">
          The API response is illustrative only; it is not derived from
          satellite imagery or real NDVI measurements.
        </p>
      </section>
    </>
  );
}
