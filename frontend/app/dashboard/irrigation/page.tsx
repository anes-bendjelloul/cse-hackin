import { PageHeader } from "@/components/PageHeader";

export default function IrrigationPage() {
  return (
    <>
      <PageHeader
        title="Water optimization"
        description="A placeholder for planning water needs and allocations."
      />
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <p className="text-sm font-medium text-forest">Not active yet</p>
        <p className="mt-2 text-slate-600">
          The API returns zero-valued mock allocations. No irrigation
          optimization is being performed.
        </p>
      </section>
    </>
  );
}
