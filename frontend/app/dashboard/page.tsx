import { PageHeader } from "@/components/PageHeader";
import { StatCard } from "@/components/StatCard";

export default function DashboardPage() {
  return (
    <>
      <PageHeader
        title="Dashboard"
        description="A starting point for your farm workspace. Values below are placeholders, not live agricultural data."
      />
      <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        Demo mode: dashboard metrics are mock placeholders.
      </div>
      <section
        aria-label="Placeholder dashboard metrics"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
      >
        <StatCard
          label="Connected farms"
          value="â€”"
          description="Registered plots are available through the authenticated farm API"
        />
        <StatCard
          label="Water allocation"
          value="â€”"
          description="No optimization has been performed"
        />
        <StatCard
          label="Vegetation monitoring"
          value="â€”"
          description="No satellite data is available"
        />
      </section>
    </>
  );
}
