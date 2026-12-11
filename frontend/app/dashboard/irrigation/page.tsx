import { PageHeader } from "@/components/PageHeader";

export default function IrrigationPage() {
  return (
    <>
      <PageHeader
        title="Water optimization"
        description="A placeholder for planning water needs and allocations."
      />
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <p className="text-sm font-medium text-forest">Draft allocations</p>
        <p className="mt-2 text-slate-600">
          Managers can calculate draft allocations for synthetic plots through the irrigation API.
        </p>
      </section>
    </>
  );
}
