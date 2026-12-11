import Link from "next/link";
import {
  Activity,
  Droplets,
  LayoutDashboard,
  Sprout,
} from "lucide-react";

const navigation = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/crops", label: "Crop recommendations", icon: Sprout },
  { href: "/dashboard/irrigation", label: "Water optimization", icon: Droplets },
  { href: "/dashboard/monitoring", label: "Monitoring", icon: Activity },
];

export function DashboardShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen md:flex">
      <aside className="border-b border-slate-200 bg-white md:min-h-screen md:w-64 md:border-b-0 md:border-r">
        <div className="px-5 py-5">
          <Link className="text-xl font-bold text-forest" href="/">
            DZAgri
          </Link>
        </div>
        <nav
          aria-label="Dashboard navigation"
          className="flex gap-1 overflow-x-auto px-3 pb-3 md:block md:space-y-1"
        >
          {navigation.map(({ href, label, icon: Icon }) => (
            <Link
              className="flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-slate-600 hover:bg-cream hover:text-forest"
              href={href}
              key={href}
            >
              <Icon aria-hidden="true" size={18} />
              {label}
            </Link>
          ))}
        </nav>
      </aside>
      <main className="min-w-0 flex-1 p-5 sm:p-8 lg:p-10">{children}</main>
    </div>
  );
}
