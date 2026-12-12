import type { NDVICompare as NDVICompareResult } from "@dzagri/shared";
import { NdviViewer } from "./NdviViewer";
import { NdviUnavailable } from "./NdviUnavailable";

function metric(value: number | undefined) {
  return typeof value === "number" ? value.toFixed(2) : "Not available";
}

function cloudCover(value: number | undefined) {
  return typeof value === "number" ? `${value}%` : "Not available";
}

export function NdviCompare({
  result,
}: {
  result: NDVICompareResult | { status: "unavailable"; message: string };
}) {
  if ("status" in result) return <NdviUnavailable message={result.message} />;
  return (
    <section className="ndvi-compare" aria-label="NDVI image comparison">
      <div className="ndvi-compare-images">
        <NdviViewer compact result={result.before} />
        <NdviViewer compact result={result.after} />
      </div>
      <div className="data-table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Average NDVI</th>
              <th>Cloud cover</th>
            </tr>
          </thead>
          <tbody>
            {[result.before, result.after].map((image) => (
              <tr key={image.date}>
                <td>{image.date}</td>
                <td>{metric(image.averageNDVI)}</td>
                <td>{cloudCover(image.cloudCoverPercent)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="ndvi-change">
        Change:{" "}
        {typeof result.change === "number"
          ? `${result.change > 0 ? "+" : ""}${result.change.toFixed(2)}`
          : "Not available because one or both average NDVI values are missing"}
      </p>
    </section>
  );
}
