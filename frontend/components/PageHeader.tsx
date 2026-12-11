interface PageHeaderProps {
  title: string;
  description: string;
}

export function PageHeader({ title, description }: PageHeaderProps) {
  return (
    <header className="mb-8">
      <p className="text-sm font-medium uppercase tracking-wide text-leaf">
        DZAgri workspace
      </p>
      <h1 className="mt-2 text-3xl font-bold text-forest">{title}</h1>
      <p className="mt-2 max-w-2xl text-slate-600">{description}</p>
    </header>
  );
}
