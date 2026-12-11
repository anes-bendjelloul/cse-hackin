import { PageHeader } from "@/components/PageHeader";

export default function CropsPage() {
  return (
    <>
      <PageHeader
        title="Crop recommendations"
        description="A placeholder for exploring crop suitability and supporting context."
      />
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <p className="text-sm font-medium text-forest">
          Plot suitability assessments
        </p>
        <p className="mt-2 text-slate-600">
          The API evaluates stored plot conditions and a proposed planting
          period. Recommendation and crop selection forms are pending.
        </p>
      </section>
    </>
  );
}
