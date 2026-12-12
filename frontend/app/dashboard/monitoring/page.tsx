"use client";

import { useEffect, useMemo, useState } from "react";
import {
  EmptyState,
  LoadingState,
  Message,
  PageHeading,
  SectionHeading,
} from "@/components/ui";
import { NdviCompare } from "@/components/monitoring/NdviCompare";
import { NdviFacts } from "@/components/monitoring/NdviFacts";
import { NdviLegend } from "@/components/monitoring/NdviLegend";
import { NdviUnavailable } from "@/components/monitoring/NdviUnavailable";
import { NdviViewer } from "@/components/monitoring/NdviViewer";
import {
  compareNDVI,
  getNDVI,
  getNDVIStatus,
  getRegions,
  refreshNDVI,
  type NDVIRegion,
  type NDVIResponse,
  type NDVIStatus,
} from "@/services/monitoring";
import type {
  NDVICompare as NDVICompareResult,
  NDVIResult,
} from "@dzagri/shared";

function isUnavailable<T extends object>(
  value: NDVIResponse<T>,
): value is { status: "unavailable"; message: string } {
  return "status" in value;
}

function otherDate(dates: string[], selected: string) {
  return [...dates].reverse().find((date) => date !== selected) ?? "";
}

export default function MonitoringPage() {
  const [regions, setRegions] = useState<NDVIRegion[]>([]);
  const [region, setRegion] = useState("");
  const [date, setDate] = useState("");
  const [comparisonDate, setComparisonDate] = useState("");
  const [result, setResult] = useState<NDVIResponse<NDVIResult> | null>(null);
  const [comparison, setComparison] =
    useState<NDVIResponse<NDVICompareResult> | null>(null);
  const [loadingRegions, setLoadingRegions] = useState(true);
  const [loadingImage, setLoadingImage] = useState(false);
  const [loadingComparison, setLoadingComparison] = useState(false);
  const [loadingLatest, setLoadingLatest] = useState(false);
  const [ndviStatus, setNdviStatus] = useState<NDVIStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getRegions()
      .then((available) => {
        if (!active) return;
        setRegions(available);
        const firstRegion = available[0];
        if (firstRegion) {
          const latest = firstRegion.dates.at(-1) ?? "";
          setRegion(firstRegion.region);
          setDate(latest);
          setComparisonDate(otherDate(firstRegion.dates, latest));
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load prepared NDVI regions.",
          );
        }
      })
      .finally(() => {
        if (active) setLoadingRegions(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    getNDVIStatus()
      .then((status) => {
        if (active) setNdviStatus(status);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not check live satellite availability.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const dates = useMemo(
    () => regions.find((item) => item.region === region)?.dates ?? [],
    [regions, region],
  );

  function chooseRegion(value: string) {
    const next = regions.find((item) => item.region === value);
    const latest = next?.dates.at(-1) ?? "";
    setRegion(value);
    setDate(latest);
    setComparisonDate(otherDate(next?.dates ?? [], latest));
    setResult(null);
    setComparison(null);
    setError(null);
  }

  async function showNDVI(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!region || !date) return;
    setError(null);
    setComparison(null);
    setLoadingImage(true);
    try {
      setResult(await getNDVI(region, date));
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not load the NDVI image.",
      );
      setResult(null);
    } finally {
      setLoadingImage(false);
    }
  }

  async function showComparison() {
    if (!region || !date || !comparisonDate) return;
    setError(null);
    setLoadingComparison(true);
    try {
      setComparison(await compareNDVI(region, date, comparisonDate));
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not compare the selected NDVI dates.",
      );
      setComparison(null);
    } finally {
      setLoadingComparison(false);
    }
  }

  async function fetchLatestNDVI() {
    if (!region || !liveFetchAvailable) return;
    setError(null);
    setComparison(null);
    setLoadingLatest(true);
    try {
      const latest = await refreshNDVI(region);
      setResult(latest);
      if (!isUnavailable(latest)) {
        try {
          const updatedRegions = await getRegions();
          setRegions(updatedRegions);
          setDate(latest.date);
          setComparisonDate(
            otherDate(
              updatedRegions.find((item) => item.region === region)?.dates ?? [],
              latest.date,
            ),
          );
        } catch (cause) {
          setError(
            cause instanceof Error
              ? `Satellite image loaded, but the date list could not be refreshed: ${cause.message}`
              : "Satellite image loaded, but the date list could not be refreshed.",
          );
        }
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not fetch the latest satellite image.",
      );
      setResult(null);
    } finally {
      setLoadingLatest(false);
    }
  }

  const availableResult =
    result && !isUnavailable(result) ? result : null;
  const liveFetchAvailable = Boolean(
    ndviStatus?.liveEnabled &&
      ndviStatus.regionsWithBbox.includes(region),
  );
  const liveFetchExplanation = !ndviStatus
    ? "Checking live satellite availability."
    : !ndviStatus.liveEnabled
      ? ndviStatus.credentialsConfigured
        ? "Live satellite retrieval is disabled by backend configuration."
        : "Configure CDSE_CLIENT_ID and CDSE_CLIENT_SECRET on the backend to enable live retrieval."
      : !ndviStatus.regionsWithBbox.includes(region)
        ? "Live retrieval is not configured for this region."
        : "";
  const hasLiveResult =
    availableResult?.source === "live" ||
    (comparison &&
      !isUnavailable(comparison) &&
      (comparison.before.source === "live" || comparison.after.source === "live"));

  return (
    <>
      <PageHeading
        eyebrow="Field intelligence"
        title="Vegetation monitoring"
        description="Review prepared Sentinel-2 vegetation index images and request live imagery where configured."
      />
      {error ? <Message tone="error">{error}</Message> : null}
      <p className="ndvi-note">
        NDVI shows how green and active the vegetation is. It is not a measure
        of yield, soil fertility or exact water need. Images are prepared
        Sentinel-2 samples from Copernicus or live Sentinel-2 imagery; one image
        alone does not show a trend.
      </p>

      {loadingRegions ? (
        <LoadingState label="Loading available regions and image dates…" />
      ) : regions.length === 0 ? (
        <EmptyState title="No prepared NDVI images are available">
          Check that the prepared imagery is present on the backend, then try
          again.
        </EmptyState>
      ) : (
        <>
          <form
            className="panel ndvi-controls"
            id="ndvi-selection"
            onSubmit={showNDVI}
          >
            <label className="field">
              <span className="field-label">Area</span>
              <select
                className="input-control"
                onChange={(event) => chooseRegion(event.target.value)}
                value={region}
              >
                {regions.map((item) => (
                  <option key={item.region} value={item.region}>
                    {item.region}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Image date</span>
              <select
                className="input-control"
                onChange={(event) => {
                  setDate(event.target.value);
                  setComparisonDate(otherDate(dates, event.target.value));
                  setResult(null);
                  setComparison(null);
                }}
                value={date}
              >
                {dates.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="button button-primary"
              disabled={!region || !date || loadingImage || loadingLatest}
              type="submit"
            >
              {loadingImage ? "Loading image…" : "Show NDVI"}
            </button>
            <button
              className="button button-secondary"
              disabled={
                !region ||
                !liveFetchAvailable ||
                loadingLatest ||
                loadingImage
              }
              onClick={() => void fetchLatestNDVI()}
              type="button"
            >
              {loadingLatest ? (
                <span className="ndvi-loading-label" aria-live="polite">
                  <span className="ndvi-spinner" aria-hidden="true" />
                  Contacting Copernicus...
                </span>
              ) : (
                "Fetch latest satellite image"
              )}
            </button>
            {!liveFetchAvailable ? (
              <p className="field-hint ndvi-live-explanation">
                {liveFetchExplanation}
              </p>
            ) : null}
          </form>

          {loadingImage ? <LoadingState label="Loading satellite image…" /> : null}
          {result && isUnavailable(result) ? (
            <NdviUnavailable />
          ) : availableResult ? (
            <section className="panel ndvi-result" aria-label="NDVI result">
              <SectionHeading title={`${availableResult.region} vegetation`} />
              <div className="ndvi-result-grid">
                <NdviViewer result={availableResult} />
                <div>
                  <NdviFacts result={availableResult} />
                  <NdviLegend />
                </div>
              </div>
              <div className="ndvi-compare-controls">
                <label className="field">
                  <span className="field-label">Compare with date</span>
                  <select
                    className="input-control"
                    disabled={dates.length < 2}
                    onChange={(event) => setComparisonDate(event.target.value)}
                    value={comparisonDate}
                  >
                    {dates
                      .filter((item) => item !== date)
                      .map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                  </select>
                </label>
                <button
                  className="button button-secondary"
                  disabled={
                    dates.length < 2 || !comparisonDate || loadingComparison
                  }
                  onClick={() => void showComparison()}
                  type="button"
                >
                  {loadingComparison
                    ? "Comparing images…"
                    : "Compare with another date"}
                </button>
                {dates.length < 2 ? (
                  <p className="field-hint">
                    Only one image is available for this region, so there is no
                    second date to compare.
                  </p>
                ) : null}
              </div>
            </section>
          ) : null}

          {loadingComparison ? (
            <LoadingState label="Comparing satellite images…" />
          ) : comparison ? (
            <section className="panel ndvi-comparison-result">
              <SectionHeading title="Date comparison" />
              <NdviCompare result={comparison} />
            </section>
          ) : null}
        </>
      )}
      <p className="ndvi-attribution">
        Contains modified Copernicus Sentinel data 2026, processed with{" "}
        {hasLiveResult ? "Sentinel Hub." : "Copernicus Browser."}
      </p>
    </>
  );
}
