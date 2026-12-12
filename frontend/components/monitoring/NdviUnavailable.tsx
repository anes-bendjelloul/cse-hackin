import Link from "next/link";

export function NdviUnavailable({ message }: { message?: string }) {
  return (
    <div className="ndvi-unavailable" role="status">
      <p>{message ?? "No cloud-free image found for this plot in this period."}</p>
      <Link className="inline-link" href="#ndvi-selection">
        Try another date range
      </Link>
    </div>
  );
}
