import type { NDVIResult } from "@dzagri/shared";

export function NdviFacts({ result }: { result: NDVIResult }) {
  const fallbackMessage = result.fallbackReason
    ? `Live image unavailable (${reasonLabel[result.fallbackReason]}). Showing a prepared image instead.`
    : null;
  return (
    <>
      <dl className="ndvi-facts">
        <div className="ndvi-average">
          <dt>Average NDVI</dt>
          {typeof result.averageNDVI === "number" ? (
            <dd>{result.averageNDVI.toFixed(2)}</dd>
          ) : (
            <dd className="ndvi-fact-unavailable">
              Average not available for this image
            </dd>
          )}
        </div>
        <div>
          <dt>Date</dt>
          <dd>{result.date}</dd>
        </div>
        <div>
          <dt>Satellite</dt>
          <dd>{result.satellite}</dd>
        </div>
        <div>
          <dt>Cloud cover</dt>
          <dd>
            {typeof result.cloudCoverPercent === "number"
              ? `${result.cloudCoverPercent}%`
              : "Not available"}
          </dd>
        </div>
        <div>
          <dt>Source</dt>
          <dd>{result.source === "live" ? "Live Sentinel-2 image" : "Prepared image"}</dd>
        </div>
      </dl>
      {fallbackMessage ? (
        <p className="ndvi-fallback-reason" role="status">
          {fallbackMessage}
        </p>
      ) : null}
    </>
  );
}

const reasonLabel: Record<NonNullable<NDVIResult["fallbackReason"]>, string> = {
  live_disabled: "live retrieval is disabled",
  no_credentials: "Copernicus credentials are not configured",
  auth_failed: "Copernicus authentication failed",
  no_image: "no suitable image was available",
  timeout: "the Copernicus request timed out",
  error: "a temporary Copernicus issue occurred",
};
