"use client";

import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import {
  EmptyState,
  LoadingState,
  Message,
  PageHeading,
  SectionHeading,
} from "@/components/ui";
import {
  getCropRecommendations,
  getFarms,
  getPlotConditions,
  savePlotConditions,
  selectCrop,
  type PlotConditionsInput,
} from "@/services/api";
import type { CropAssessment, Farm } from "@/types";

const crops = [
  { id: "tomato", label: "Tomato" },
  { id: "potato", label: "Potato" },
  { id: "wheat", label: "Wheat" },
] as const;
type CropId = (typeof crops)[number]["id"];

function localDate() {
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 10);
}

function emptyWindows() {
  return Object.fromEntries(
    crops.map(({ id }) => [id, { start: "", end: "", source: "" }]),
  ) as Record<CropId, { start: string; end: string; source: string }>;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "The request could not be completed.";
}

export default function CropsPage() {
  const { ready, token, user } = useAuth();
  const [farms, setFarms] = useState<Farm[]>([]);
  const [plotId, setPlotId] = useState("");
  const [farmsLoading, setFarmsLoading] = useState(true);
  const [conditionsLoading, setConditionsLoading] = useState(false);
  const [savingConditions, setSavingConditions] = useState(false);
  const [assessing, setAssessing] = useState(false);
  const [selecting, setSelecting] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [assessment, setAssessment] = useState<CropAssessment | null>(null);
  const [conditionsExist, setConditionsExist] = useState(false);
  const [region, setRegion] = useState("");
  const [soilType, setSoilType] = useState("");
  const [soilPh, setSoilPh] = useState("");
  const [drainage, setDrainage] = useState<"" | "well_drained" | "waterlogged" | "unknown">("");
  const [observedAt, setObservedAt] = useState(localDate);
  const [conditionsSource, setConditionsSource] = useState("");
  const [assumptions, setAssumptions] = useState("");
  const [windows, setWindows] = useState(emptyWindows);
  const [plantingDate, setPlantingDate] = useState(localDate);
  const [assessmentEnd, setAssessmentEnd] = useState("");
  const [temperature, setTemperature] = useState("");
  const [climateSource, setClimateSource] = useState("");
  const [acknowledgeLimitations, setAcknowledgeLimitations] = useState(false);

  useEffect(() => {
    if (!ready) return;
    if (!token) {
      setFarms([]);
      setPlotId("");
      setFarmsLoading(false);
      return;
    }

    let active = true;
    setFarmsLoading(true);
    setLoadError(null);
    getFarms(token)
      .then(({ data }) => {
        if (!active) return;
        const available = data.filter((farm) => farm.active);
        setFarms(available);
        setPlotId((current) =>
          available.some((farm) => farm.plotId === current)
            ? current
            : available[0]?.plotId ?? "",
        );
      })
      .catch((cause: unknown) => {
        if (active) setLoadError(errorMessage(cause));
      })
      .finally(() => {
        if (active) setFarmsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [ready, token]);

  useEffect(() => {
    if (!token || !plotId) {
      setConditionsExist(false);
      return;
    }
    let active = true;
    setConditionsLoading(true);
    setConditionsExist(false);
    setError(null);
    setNotice(null);
    setAssessment(null);
    const selectedFarm = farms.find((farm) => farm.plotId === plotId);
    setRegion(selectedFarm?.region ?? "");
    setSoilType(selectedFarm?.soilType ?? "");
    setSoilPh("");
    setDrainage("");
    setConditionsSource("");
    setAssumptions("");
    setWindows(emptyWindows());
    getPlotConditions(token, plotId)
      .then(({ data }) => {
        if (!active) return;
        if (data) {
          setConditionsExist(true);
          setRegion(data.region);
          setSoilType(data.soilType ?? "");
          setSoilPh(data.soilPh === undefined ? "" : String(data.soilPh));
          setDrainage(data.drainage ?? "");
          setObservedAt(data.observedAt);
          setConditionsSource(data.source);
          setAssumptions(data.assumptions);
          const nextWindows = emptyWindows();
          data.plantingWindows.forEach((window) => {
            nextWindows[window.cropId] = {
              start: window.start,
              end: window.end,
              source: window.source,
            };
          });
          setWindows(nextWindows);
        } else {
          setConditionsExist(false);
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(errorMessage(cause));
      })
      .finally(() => {
        if (active) setConditionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, plotId, farms]);

  const selectedFarm = useMemo(
    () => farms.find((farm) => farm.plotId === plotId) ?? null,
    [farms, plotId],
  );

  async function saveConditions(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !plotId) return;
    setError(null);
    setNotice(null);
    const parsedPh = soilPh.trim() === "" ? undefined : Number(soilPh);
    if (!region.trim() || !conditionsSource.trim()) {
      setError("Enter both a region and the source of the plot conditions.");
      return;
    }
    if (parsedPh !== undefined && (!Number.isFinite(parsedPh) || parsedPh < 0 || parsedPh > 14)) {
      setError("Soil pH must be between 0 and 14.");
      return;
    }
    const plantingWindows: PlotConditionsInput["plantingWindows"] = [];
    for (const { id, label } of crops) {
      const window = windows[id];
      const hasAnyValue = Boolean(window.start || window.end || window.source.trim());
      if (!hasAnyValue) continue;
      if (!window.start || !window.end || !window.source.trim() || window.end < window.start) {
        setError(`Complete the start date, end date and source for the ${label.toLowerCase()} planting window.`);
        return;
      }
      plantingWindows.push({
        cropId: id,
        start: window.start,
        end: window.end,
        source: window.source.trim(),
      });
    }
    const input: PlotConditionsInput = {
      region: region.trim(),
      ...(soilType.trim() ? { soilType: soilType.trim() } : {}),
      ...(parsedPh !== undefined ? { soilPh: parsedPh } : {}),
      ...(drainage ? { drainage } : {}),
      observedAt,
      source: conditionsSource.trim(),
      assumptions,
      plantingWindows,
    };
    setSavingConditions(true);
    try {
      await savePlotConditions(token, plotId, input);
      setConditionsExist(true);
      setNotice("Sourced plot conditions saved. You can now request an assessment.");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSavingConditions(false);
    }
  }

  async function requestAssessment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !plotId) return;
    setError(null);
    setNotice(null);
    if (assessmentEnd <= plantingDate) {
      setError("Assessment end must be after the planting date.");
      return;
    }
    if (
      temperature.trim() &&
      (!Number.isFinite(Number(temperature)) ||
        Number(temperature) < -80 ||
        Number(temperature) > 70)
    ) {
      setError("Mean temperature must be a number between -80 and 70 °C.");
      return;
    }
    if (temperature.trim() && !climateSource.trim()) {
      setError("Provide the source for the climate temperature.");
      return;
    }
    setAssessing(true);
    try {
      const result = await getCropRecommendations(token, {
        plotId,
        plantingDate,
        assessmentEnd,
        ...(temperature.trim()
          ? {
              climate: {
                periodStart: plantingDate,
                periodEnd: assessmentEnd,
                meanTemperatureC: Number(temperature),
                source: climateSource.trim(),
              },
            }
          : {}),
      });
      setAssessment(result.data);
      setAcknowledgeLimitations(false);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setAssessing(false);
    }
  }

  async function chooseCrop(cropId: string) {
    if (!token || !assessment || !acknowledgeLimitations) return;
    setSelecting(cropId);
    setError(null);
    setNotice(null);
    try {
      const result = await selectCrop(token, assessment.assessmentId, {
        cropId,
        acknowledgeLimitations: true,
      });
      setNotice(`Crop recorded as a planned planting (${result.data.plantingId}). It will not become active until explicitly activated.`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSelecting(null);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="Crop planning"
        title="Crop recommendations"
        description="Record sourced plot conditions, assess a proposed planting period and review the backend’s criteria before planning a crop."
      />
      {!token ? (
        <EmptyState title="Connect your backend account">
          Crop conditions and assessments are private API data. Connect with
          your DZAgri bearer credential to continue.
        </EmptyState>
      ) : farmsLoading ? (
        <LoadingState label="Loading your plots…" />
      ) : loadError ? (
        <Message tone="error">{loadError}</Message>
      ) : farms.length === 0 ? (
        <EmptyState title="No active plots available">
          Register or reactivate a plot before recording conditions or requesting
          crop recommendations.
        </EmptyState>
      ) : (
        <>
          {error ? <Message tone="error">{error}</Message> : null}
          {notice ? <Message tone="success">{notice}</Message> : null}
          <label className="field" style={{ maxWidth: 480, marginBottom: 24 }}>
            <span className="field-label">Plot</span>
            <select
              className="input-control"
              onChange={(event) => setPlotId(event.target.value)}
              value={plotId}
            >
              {farms.map((farm) => (
                <option key={farm.plotId} value={farm.plotId}>
                  {farm.name} · {farm.crop}
                </option>
              ))}
            </select>
          </label>
          {conditionsLoading ? (
            <LoadingState label="Loading saved plot conditions…" />
          ) : (
            <>
              <section className="panel" aria-labelledby="conditions-title">
                <SectionHeading title="Plot conditions and local calendar" />
                <p className="field-hint">
                  Recommendations use the backend’s sourced criteria. Enter
                  observed values and locally verified planting windows; unknown
                  data remains explicitly unassessed.
                </p>
                <form className="form-grid" onSubmit={saveConditions}>
                  <label className="field">
                    <span className="field-label">Region / wilaya</span>
                    <input className="input-control" onChange={(event) => setRegion(event.target.value)} required value={region} />
                  </label>
                  <label className="field">
                    <span className="field-label">Soil type (optional)</span>
                    <input className="input-control" onChange={(event) => setSoilType(event.target.value)} value={soilType} />
                  </label>
                  <label className="field">
                    <span className="field-label">Soil pH (optional)</span>
                    <input className="input-control" max="14" min="0" onChange={(event) => setSoilPh(event.target.value)} step="any" type="number" value={soilPh} />
                  </label>
                  <label className="field">
                    <span className="field-label">Drainage (optional)</span>
                    <select className="input-control" onChange={(event) => setDrainage(event.target.value as typeof drainage)} value={drainage}>
                      <option value="">Not assessed</option>
                      <option value="well_drained">Well drained</option>
                      <option value="waterlogged">Waterlogged</option>
                      <option value="unknown">Unknown</option>
                    </select>
                  </label>
                  <label className="field">
                    <span className="field-label">Observation date</span>
                    <input className="input-control" onChange={(event) => setObservedAt(event.target.value)} required type="date" value={observedAt} />
                  </label>
                  <label className="field">
                    <span className="field-label">Conditions source</span>
                    <input className="input-control" onChange={(event) => setConditionsSource(event.target.value)} placeholder="Soil test, survey, or source reference" required value={conditionsSource} />
                  </label>
                  <label className="field" style={{ gridColumn: "1 / -1" }}>
                    <span className="field-label">Assumptions and notes</span>
                    <textarea className="input-control" onChange={(event) => setAssumptions(event.target.value)} rows={2} value={assumptions} />
                  </label>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <p className="field-label">Local planting windows (optional)</p>
                    <div className="form-grid">
                      {crops.map(({ id, label }) => (
                        <div className="field" key={id}>
                          <span className="field-label">{label}</span>
                          <input aria-label={`${label} window start`} className="input-control" onChange={(event) => setWindows((current) => ({ ...current, [id]: { ...current[id], start: event.target.value } }))} type="date" value={windows[id].start} />
                          <input aria-label={`${label} window end`} className="input-control" onChange={(event) => setWindows((current) => ({ ...current, [id]: { ...current[id], end: event.target.value } }))} type="date" value={windows[id].end} />
                          <input aria-label={`${label} window source`} className="input-control" onChange={(event) => setWindows((current) => ({ ...current, [id]: { ...current[id], source: event.target.value } }))} placeholder="Verified local calendar source" value={windows[id].source} />
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="form-actions" style={{ gridColumn: "1 / -1" }}>
                    <button className="button button-primary" disabled={savingConditions} type="submit">
                      {savingConditions ? "Saving…" : conditionsExist ? "Update sourced conditions" : "Save sourced conditions"}
                    </button>
                  </div>
                </form>
              </section>

              <section className="panel" style={{ marginTop: 24 }}>
                <SectionHeading title="Assess a planting period" />
                <p className="field-hint">
                  Temperature is optional and must include its source. Water
                  suitability stays unassessed unless a sourced seasonal
                  estimate is supplied through the API.
                </p>
                <form className="form-grid" onSubmit={requestAssessment}>
                  <label className="field">
                    <span className="field-label">Planting date</span>
                    <input className="input-control" onChange={(event) => setPlantingDate(event.target.value)} required type="date" value={plantingDate} />
                  </label>
                  <label className="field">
                    <span className="field-label">Assessment end</span>
                    <input className="input-control" onChange={(event) => setAssessmentEnd(event.target.value)} required type="date" value={assessmentEnd} />
                  </label>
                  <label className="field">
                    <span className="field-label">Mean temperature °C (optional)</span>
                    <input className="input-control" max="70" min="-80" onChange={(event) => setTemperature(event.target.value)} step="any" type="number" value={temperature} />
                  </label>
                  <label className="field">
                    <span className="field-label">Climate source</span>
                    <input className="input-control" onChange={(event) => setClimateSource(event.target.value)} placeholder="Required when temperature is entered" value={climateSource} />
                  </label>
                  <div className="form-actions" style={{ gridColumn: "1 / -1" }}>
                    <button className="button button-primary" disabled={!conditionsExist || assessing} type="submit">
                      {assessing ? "Assessing…" : "Request recommendation"}
                    </button>
                    {!conditionsExist ? <span className="field-hint">Save plot conditions before requesting an assessment.</span> : null}
                  </div>
                </form>
              </section>
            </>
          )}

          {assessment ? (
            <section style={{ marginTop: 30 }}>
              <SectionHeading title="Assessment results" />
              <p className="field-hint">
                Assessment {assessment.assessmentId} · model {assessment.modelVersion} · planting {assessment.plantingDate} to {assessment.assessmentEnd}
              </p>
              <div className="crop-candidate-grid">
                {assessment.candidates.map((candidate) => (
                  <article className="panel" key={candidate.cropId}>
                    <div className="section-heading">
                      <h3 className="font-display">{candidate.crop}</h3>
                      <span className={`status-pill ${candidate.status === "suitable" ? "status-pill-olive" : ""}`}>
                        {candidate.status.replaceAll("_", " ")}
                      </span>
                    </div>
                    <p className="candidate-score">
                      {candidate.suitabilityScore === null ? "Score unavailable" : `${candidate.suitabilityScore}% suitability`}
                    </p>
                    <p className="field-hint">Water: {candidate.water.status.replaceAll("_", " ")}</p>
                    <ul className="candidate-criteria">
                      {candidate.criteria.map((criterion) => (
                        <li key={criterion.criterion}>
                          <strong>{criterion.criterion.replaceAll("_", " ")} · {criterion.status}</strong>
                          <span>{criterion.reason}</span>
                        </li>
                      ))}
                    </ul>
                    {candidate.assumptions.length ? (
                      <p className="field-hint">Limitations: {candidate.assumptions.join(" ")}</p>
                    ) : null}
                    {user?.role === "farmer" &&
                    (candidate.status === "suitable" || candidate.status === "conditional") ? (
                      <button
                        className="button button-secondary"
                        disabled={!acknowledgeLimitations || selecting !== null}
                        onClick={() => void chooseCrop(candidate.cropId)}
                        type="button"
                      >
                        {selecting === candidate.cropId ? "Saving plan…" : `Plan ${candidate.crop}`}
                      </button>
                    ) : null}
                  </article>
                ))}
              </div>
              {user?.role === "farmer" ? (
                <label className="field" style={{ marginTop: 16 }}>
                  <span>
                    <input checked={acknowledgeLimitations} onChange={(event) => setAcknowledgeLimitations(event.target.checked)} type="checkbox" />{" "}
                    I acknowledge the assessment assumptions and limitations before planning a crop.
                  </span>
                </label>
              ) : null}
            </section>
          ) : null}
          {selectedFarm ? (
            <p className="field-hint" style={{ marginTop: 20 }}>
              Plot {selectedFarm.plotId} · {selectedFarm.areaHectares} ha · current crop {selectedFarm.crop}. Crop planning does not activate a planting; the backend requires a separate owner action.
            </p>
          ) : null}
        </>
      )}
    </>
  );
}
