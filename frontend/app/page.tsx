import Link from "next/link";
import { ArrowRight, Droplets, Leaf, MapPin } from "lucide-react";
import { ApiConnectionStatus } from "@/components/ApiConnectionStatus";

const features = [
  {
    icon: Leaf,
    title: "Crop planning",
    description: "A place to explore crop recommendations and their context.",
  },
  {
    icon: Droplets,
    title: "Water awareness",
    description: "Prepare tools for planning water use across farms.",
  },
  {
    icon: MapPin,
    title: "Field monitoring",
    description: "A starting point for regional and satellite monitoring.",
  },
];

export default function HomePage() {
  return (
    <main className="min-h-screen overflow-hidden">
      <header className="mx-auto flex max-w-7xl items-center justify-between px-6 py-6">
        <Link className="text-xl font-bold text-forest" href="/">
          DZAgri
        </Link>
        <Link
          className="rounded-lg px-4 py-2 text-sm font-medium text-forest hover:bg-white"
          href="/dashboard"
        >
          Open dashboard
        </Link>
      </header>
      <section className="mx-auto grid max-w-7xl items-center gap-12 px-6 py-16 lg:grid-cols-2 lg:py-24">
        <div>
          <p className="font-medium text-leaf">
            Sustainable agriculture · Algeria
          </p>
          <h1 className="mt-5 max-w-2xl text-5xl font-bold leading-tight text-forest sm:text-6xl">
            Grow with better insight.
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-8 text-slate-600">
            DZAgri is a starter workspace for crop planning, water awareness,
            and farm monitoring. This project currently uses clearly labeled
            placeholder data.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              className="inline-flex items-center gap-2 rounded-xl bg-forest px-5 py-3 font-medium text-white hover:bg-leaf"
              href="/dashboard"
            >
              Explore dashboard <ArrowRight aria-hidden="true" size={18} />
            </Link>
          </div>
          <ApiConnectionStatus />
        </div>
        <div className="rounded-3xl bg-forest p-8 text-white shadow-xl sm:p-12">
          <p className="text-sm font-medium uppercase tracking-widest text-emerald-200">
            Project preview
          </p>
          <p className="mt-6 text-3xl font-semibold leading-snug">
            One workspace for sustainable farm decisions.
          </p>
          <p className="mt-4 leading-7 text-emerald-50/80">
            Frontend and API are connected with demo responses. Real datasets
            and decision logic are not part of this starter.
          </p>
        </div>
      </section>
      <section className="mx-auto grid max-w-7xl gap-5 px-6 pb-20 md:grid-cols-3">
        {features.map(({ icon: Icon, title, description }) => (
          <article
            className="rounded-2xl border border-slate-200 bg-white p-6"
            key={title}
          >
            <Icon aria-hidden="true" className="text-leaf" size={24} />
            <h2 className="mt-4 font-semibold text-forest">{title}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              {description}
            </p>
          </article>
        ))}
      </section>
    </main>
  );
}
