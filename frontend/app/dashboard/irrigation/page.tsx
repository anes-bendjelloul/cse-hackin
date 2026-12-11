"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAuth } from "@/components/AuthProvider";
import {
  EmptyState,
  LoadingState,
  Message,
  MetricStrip,
  PageHeading,
  SectionHeading,
} from "@/components/ui";
import {
  getDailyDemand,
  getDailyPolicy,
  getMyQuota,
  getPoolPlots,
  getPools,
  optimizeIrrigation,
  publishIrrigationDraft,
  savePlotDemand,
  saveDailyPolicy,
  type DailyDemandSummary,
  type DailyPolicy,
} from "@/services/api";
import type {
  DailyDemandInput,
  FarmerQuota,
  RegisteredPlot,
  ResourcePool,
  StoredIrrigationDraft,
} from "@/types";

function localDate() {
  const date = new Date();
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "The request could not be completed.";
}

function formatM3(value: number) {
  return `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })} m³`;
}

interface DemandForm {
  cropCoefficient: string;
  referenceEtMm: string;
  effectiveRainMm: string;
  source: string;
  assumptions: string;
}

function blankDemandForm(): DemandForm {
  return {
    cropCoefficient: "",
    referenceEtMm: "",
    effectiveRainMm: "",
    source: "",
    assumptions: "",
  };
}

export default function IrrigationPage() {
  const { ready, token, user } = useAuth();
  const [pools, setPools] = useState<ResourcePool[]>([]);
  const [poolId, setPoolId] = useState("");
  const [day, setDay] = useState(localDate);
  const [plots, setPlots] = useState<RegisteredPlot[]>([]);
  const [demandInputs, setDemandInputs] = useState<Record<string, DemandForm>>({});
  const [demand, setDemand] = useState<DailyDemandSummary | null>(null);
  const [policy, setPolicy] = useState<DailyPolicy | null>(null);
  const [quota, setQuota] = useState<FarmerQuota | null>(null);
  const [draft, setDraft] = useState<StoredIrrigationDraft | null>(null);
  const [draftSource, setDraftSource] = useState<string | null>(null);
  const [waterBudget, setWaterBudget] = useState("");
  const [minimumCoverage, setMinimumCoverage] = useState("");
  const [priorities, setPriorities] = useState<Record<string, string>>({});
  const [poolsLoading, setPoolsLoading] = useState(true);
  const [dataLoading, setDataLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demandError, setDemandError] = useState<string | null>(null);
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [approveEmergency, setApproveEmergency] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [dataReload, setDataReload] = useState(0);

  useEffect(() => {
    if (!ready) return;
    if (!token) {
      setPools([]);
      setPoolId("");
      setPoolsLoading(false);
      return;
    }

    let active = true;
    setPoolsLoading(true);
    getPools(token)
      .then(({ data }) => {
        if (!active) return;
        setPools(data);
        setPoolId((current) =>
          data.some((pool) => pool.id === current) ? current : data[0]?.id ?? "",
        );
      })
      .catch((cause: unknown) => {
        if (active) setError(messageOf(cause));
      })
      .finally(() => {
        if (active) setPoolsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [ready, token, reloadKey]);

  const loadPoolData = useCallback(async (isActive: () => boolean) => {
    if (!token || !poolId || !day || !user) return;
    setDataLoading(true);
    setError(null);
    setDemandError(null);
    setPolicyError(null);
    setNotice(null);
    setDraft(null);
    setDraftSource(null);
    setQuota(null);
    setDemand(null);
    setPolicy(null);

    try {
      if (user.role === "farmer") {
        const [plotsResult, quotaResult] = await Promise.all([
          getPoolPlots(token, poolId),
          getMyQuota(token, poolId, day),
        ]);
        if (isActive()) {
          setPlots(plotsResult.data);
          setQuota(quotaResult.data);
        }
        return;
      }

      const results = await Promise.allSettled([
        getPoolPlots(token, poolId),
        getDailyDemand(token, poolId, day),
        getDailyPolicy(token, poolId, day),
      ]);
      if (!isActive()) return;

      const [plotResult, demandResult, policyResult] = results;
      if (plotResult.status === "fulfilled") {
        setPlots(plotResult.value.data);
        const existingInputs =
          demandResult.status === "fulfilled"
            ? demandResult.value.data.plots
            : [];
        setDemandInputs((current) => {
          const next: Record<string, DemandForm> = {};
          for (const plot of plotResult.value.data) {
            if (!plot.active || plot.crop === "fallow") continue;
            const existing = existingInputs.find((input) => input.plotId === plot.plotId);
            next[plot.plotId] = existing
              ? {
                  cropCoefficient: String(existing.cropCoefficient),
                  referenceEtMm: String(existing.referenceEtMm),
                  effectiveRainMm: String(existing.effectiveRainMm),
                  source: existing.source,
                  assumptions: existing.assumptions,
                }
              : current[plot.plotId] ?? blankDemandForm();
          }
          return next;
        });
        setPriorities((current) => {
          const next: Record<string, string> = {};
          for (const plot of plotResult.value.data) {
            if (plot.active && plot.crop !== "fallow") {
              next[plot.plotId] = String(
                policyResult.status === "fulfilled"
                  ? policyResult.value.data.priorities[plot.plotId] ?? ""
                  : current[plot.plotId] ?? "",
              );
            }
          }
          return next;
        });
      } else {
        setError(messageOf(plotResult.reason));
      }
      if (demandResult.status === "fulfilled") {
        setDemand(demandResult.value.data);
      } else {
        setDemand(null);
        setDemandError(messageOf(demandResult.reason));
      }
      if (policyResult.status === "fulfilled") {
        setPolicy(policyResult.value.data);
        setWaterBudget(String(policyResult.value.data.availableWaterM3));
        setMinimumCoverage(String(policyResult.value.data.minimumCoverage));
      } else {
        setPolicy(null);
        setPolicyError(messageOf(policyResult.reason));
      }
    } catch (cause) {
      if (isActive()) setError(messageOf(cause));
    } finally {
      if (isActive()) setDataLoading(false);
    }
  }, [token, poolId, day, user]);

  useEffect(() => {
    if (!user || !token || !poolId || !day) {
      setDataLoading(false);
      return;
    }
    let active = true;
    void loadPoolData(() => active);
    return () => {
      active = false;
    };
  }, [user, token, poolId, day, loadPoolData, dataReload]);

  const activePlots = useMemo(
    () => plots.filter((plot) => plot.active && plot.crop !== "fallow"),
    [plots],
  );
  const allocations = draft?.plots ?? [];

  async function saveDemandInputs(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !activePlots.length) return;
    setError(null);
    setNotice(null);
    const values: Array<{ plotId: string; input: DailyDemandInput }> = [];
    for (const plot of activePlots) {
      const form = demandInputs[plot.plotId] ?? blankDemandForm();
      const cropCoefficient = Number(form.cropCoefficient);
      const referenceEtMm = Number(form.referenceEtMm);
      const effectiveRainMm = Number(form.effectiveRainMm);
      if (
        !Number.isFinite(cropCoefficient) ||
        cropCoefficient < 0 ||
        !Number.isFinite(referenceEtMm) ||
        referenceEtMm < 0 ||
        !Number.isFinite(effectiveRainMm) ||
        effectiveRainMm < 0 ||
        !form.source.trim()
      ) {
        setError(`Enter non-negative daily values and a source for plot ${plot.plotId}.`);
        return;
      }
      values.push({
        plotId: plot.plotId,
        input: {
          cropCoefficient,
          referenceEtMm,
          effectiveRainMm,
          source: form.source.trim(),
          assumptions: form.assumptions,
        },
      });
    }

    setSaving(true);
    try {
      await Promise.all(
        values.map(({ plotId, input }) =>
          savePlotDemand(token, plotId, day, input),
        ),
      );
      setNotice("Daily demand inputs saved. The backend demand summary is refreshing.");
      setDataReload((value) => value + 1);
    } catch (cause) {
      setError(`One or more daily inputs could not be saved; some plots may already have updated. ${messageOf(cause)}`);
    } finally {
      setSaving(false);
    }
  }

  async function runOptimization(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !poolId) return;
    setError(null);
    setNotice(null);

    const availableWaterM3 = Number(waterBudget);
    const coverage = Number(minimumCoverage);
    if (!Number.isFinite(availableWaterM3) || availableWaterM3 < 0) {
      setError("Enter a non-negative water budget in cubic metres.");
      return;
    }
    if (!Number.isFinite(coverage) || coverage < 0 || coverage > 1) {
      setError("Minimum coverage must be a ratio between 0 and 1.");
      return;
    }
    const priorityValues: Record<string, number> = {};
    for (const plot of activePlots) {
      const value = Number(priorities[plot.plotId]);
      if (!Number.isFinite(value) || value <= 0 || value > 1e6) {
        setError(`Enter a priority greater than 0 and at most 1,000,000 for plot ${plot.plotId}.`);
        return;
      }
      priorityValues[plot.plotId] = value;
    }

    setSaving(true);
    try {
      await saveDailyPolicy(token, poolId, day, {
        availableWaterM3,
        minimumCoverage: coverage,
        priorities: priorityValues,
      });
      const result = await optimizeIrrigation(token, { poolId, day });
      setPolicy({
        availableWaterM3,
        minimumCoverage: coverage,
        priorities: priorityValues,
        revision: 0,
      });
      setDraft(result.data);
      setDraftSource(result.source);
      setApproveEmergency(false);
      setNotice("The backend returned a draft allocation. Review it before publishing.");
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setSaving(false);
    }
  }

  async function publishDraft() {
    if (!token || !draft) return;
    if (draft.status === "infeasible_fallback" && !approveEmergency) return;
    if (!window.confirm("Publish this reviewed allocation to farmers?")) return;
    setSaving(true);
    setError(null);
    try {
      const response = await publishIrrigationDraft(
        token,
        draft.draftId,
        draft.status === "infeasible_fallback" && approveEmergency,
      );
      setNotice(`Allocation published at ${new Date(response.data.publishedAt).toLocaleString()}.`);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow={user?.role === "farmer" ? "Farmer workspace" : "Water manager"}
        title={user?.role === "farmer" ? "My water quota" : "Water allocation"}
        description={
          user?.role === "farmer"
            ? "View published water allocations for your plots."
            : "Set a daily pool budget and priorities, then ask the backend optimizer to prepare a reviewable allocation."
        }
      />

      {!token ? (
        <EmptyState title="Connect your backend account">
          A manager credential is required to configure demand and calculate
          allocations. Farmers can use their credential to view published quotas.
        </EmptyState>
      ) : poolsLoading ? (
        <LoadingState label="Loading resource pools…" />
      ) : error && pools.length === 0 ? (
        <Message tone="error">{error}</Message>
      ) : pools.length === 0 ? (
        <EmptyState title="No resource pools are assigned">
          Ask an administrator to add your account to a resource pool.
        </EmptyState>
      ) : (
        <>
          <div className="form-grid">
            <label className="field">
              <span className="field-label">Resource pool</span>
              <select
                className="input-control"
                onChange={(event) => {
                  setPoolId(event.target.value);
                  setDraft(null);
                }}
                value={poolId}
              >
                {pools.map((pool) => <option key={pool.id} value={pool.id}>{pool.name}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Allocation day</span>
              <input
                className="input-control"
                onChange={(event) => {
                  setDay(event.target.value);
                  setDraft(null);
                }}
                required
                type="date"
                value={day}
              />
            </label>
          </div>

          {dataLoading ? <LoadingState label="Loading demand, policy and plots…" /> : null}
          {error ? <Message tone="error">{error}</Message> : null}
          {notice ? <Message tone="success">{notice}</Message> : null}

          {user?.role === "farmer" ? (
            dataLoading ? null : quota ? (
              <>
                <MetricStrip
                  items={[
                    { label: "Allocated to you", value: formatM3(quota.allocatedM3), tone: "olive" },
                    { label: "Pool", value: quota.poolId },
                    { label: "Allocation day", value: quota.day },
                  ]}
                />
                <SectionHeading title="Published plot quotas" />
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr><th>Plot</th><th>Crop</th><th className="table-number">Allocated (m³)</th></tr>
                    </thead>
                    <tbody>
                      {quota.plots.map((plot) => (
                        <tr key={plot.plotId}>
                          <td>{plot.plotId}</td>
                          <td>{plot.crop}</td>
                          <td className="table-number">{formatM3(plot.allocatedM3)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : !dataLoading ? (
              <EmptyState title="No published quota for this day">
                A manager has not published an allocation for this pool and date.
              </EmptyState>
            ) : null
          ) : user?.role === "manager" && !dataLoading ? (
            <>
              {policyError ? (
                <Message tone="warning">
                  No saved policy was returned: {policyError} Enter a budget and
                  priorities below to create one.
                </Message>
              ) : null}
              {demandError ? (
                <Message tone="warning">
                  Demand is unavailable: {demandError} Check that daily inputs
                  have been recorded for every eligible plot.
                </Message>
              ) : null}

              {activePlots.length ? (
                <form className="panel" onSubmit={saveDemandInputs} style={{ marginTop: 24 }}>
                  <SectionHeading title="Daily demand inputs" />
                  <p className="field-hint">
                    Enter values from your reviewed daily climate and crop
                    sources. The backend calculates demand; these inputs do not
                    calculate allocations in the frontend.
                  </p>
                  <div className="data-table-wrap" style={{ marginTop: 14 }}>
                    <table className="data-table demand-input-table">
                      <thead>
                        <tr>
                          <th>Plot</th>
                          <th className="table-number">Crop coefficient</th>
                          <th className="table-number">Reference ET (mm)</th>
                          <th className="table-number">Effective rain (mm)</th>
                          <th>Source</th>
                          <th>Assumptions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activePlots.map((plot) => {
                          const form = demandInputs[plot.plotId] ?? blankDemandForm();
                          const update = (key: keyof DemandForm, value: string) =>
                            setDemandInputs((current) => ({
                              ...current,
                              [plot.plotId]: {
                                ...(current[plot.plotId] ?? blankDemandForm()),
                                [key]: value,
                              },
                            }));
                          return (
                            <tr key={plot.plotId}>
                              <td>{plot.plotId}<span className="field-hint" style={{ display: "block" }}>{plot.crop}</span></td>
                              <td><input aria-label={`Crop coefficient for ${plot.plotId}`} className="input-control" min="0" onChange={(event) => update("cropCoefficient", event.target.value)} step="any" type="number" value={form.cropCoefficient} /></td>
                              <td><input aria-label={`Reference evapotranspiration for ${plot.plotId}`} className="input-control" min="0" onChange={(event) => update("referenceEtMm", event.target.value)} step="any" type="number" value={form.referenceEtMm} /></td>
                              <td><input aria-label={`Effective rain for ${plot.plotId}`} className="input-control" min="0" onChange={(event) => update("effectiveRainMm", event.target.value)} step="any" type="number" value={form.effectiveRainMm} /></td>
                              <td><input aria-label={`Source for ${plot.plotId}`} className="input-control" onChange={(event) => update("source", event.target.value)} required value={form.source} /></td>
                              <td><input aria-label={`Assumptions for ${plot.plotId}`} className="input-control" onChange={(event) => update("assumptions", event.target.value)} value={form.assumptions} /></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="form-actions">
                    <button className="button button-secondary" disabled={saving} type="submit">
                      {saving ? "Saving inputs…" : "Save daily inputs"}
                    </button>
                  </div>
                </form>
              ) : null}

              {demand ? (
                <>
                  <MetricStrip
                    items={[
                      { label: "Requested demand", value: formatM3(demand.demandM3) },
                      { label: "Eligible plots", value: String(demand.plots.length) },
                      { label: "Available budget", value: policy ? formatM3(policy.availableWaterM3) : "Not set" },
                    ]}
                  />
                  <SectionHeading title="Farmers’ demand" />
                  <div className="data-table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr><th>Plot</th><th>Crop</th><th className="table-number">Area (ha)</th><th className="table-number">Requested (m³)</th><th>Source</th></tr>
                      </thead>
                      <tbody>
                        {demand.plots.map((plot) => (
                          <tr key={plot.plotId}>
                            <td>{plot.plotId}</td>
                            <td>{plot.crop}</td>
                            <td className="table-number">{plot.areaHa.toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
                            <td className="table-number">{formatM3(plot.demandM3)}</td>
                            <td>{plot.source}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : null}

              <form className="panel" onSubmit={runOptimization} style={{ marginTop: 28 }}>
                <h2 className="panel-heading font-display">Daily budget and priority policy</h2>
                <p className="field-hint">
                  The backend requires a positive priority for every active,
                  non-fallow plot. The optimizer processes all eligible plots in
                  this pool; individual plot selection is not supported by this API.
                </p>
                <div className="form-grid">
                  <label className="field">
                    <span className="field-label">Available water (m³)</span>
                    <input
                      className="input-control"
                      min="0"
                      onChange={(event) => setWaterBudget(event.target.value)}
                      required
                      step="any"
                      type="number"
                      value={waterBudget}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">Minimum coverage (0–1)</span>
                    <input
                      className="input-control"
                      max="1"
                      min="0"
                      onChange={(event) => setMinimumCoverage(event.target.value)}
                      required
                      step="any"
                      type="number"
                      value={minimumCoverage}
                    />
                  </label>
                </div>
                {activePlots.length ? (
                  <div className="data-table-wrap" style={{ marginTop: 18 }}>
                    <table className="data-table">
                      <thead><tr><th>Plot</th><th>Crop</th><th className="table-number">Priority</th></tr></thead>
                      <tbody>
                        {activePlots.map((plot) => (
                          <tr key={plot.plotId}>
                            <td>{plot.plotId}</td>
                            <td>{plot.crop}</td>
                            <td className="table-number">
                              <input
                                aria-label={`Priority for ${plot.plotId}`}
                                className="input-control"
                                min="0.0001"
                                onChange={(event) => setPriorities({ ...priorities, [plot.plotId]: event.target.value })}
                                required
                                step="any"
                                style={{ maxWidth: 140, textAlign: "right" }}
                                type="number"
                                value={priorities[plot.plotId] ?? ""}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState title="No eligible plots in this pool">
                    Add active plots before setting priorities.
                  </EmptyState>
                )}
                <div className="form-actions">
                  <button className="button button-primary" disabled={saving || !activePlots.length} type="submit">
                    {saving ? "Calculating…" : "Optimize allocation"}
                  </button>
                </div>
              </form>

              {draft ? (
                <section aria-labelledby="allocation-title">
                  <SectionHeading title="Proposed allocation" />
                  <MetricStrip
                    items={[
                      { label: "Requested", value: formatM3(draft.demandM3) },
                      { label: "Allocated", value: formatM3(draft.allocatedM3), tone: "olive" },
                      { label: "Water deficit", value: formatM3(draft.unmetM3) },
                      { label: "Unused water", value: formatM3(draft.unusedM3) },
                    ]}
                  />
                  <p id="allocation-title" className="field-hint">
                    Draft {draft.draftId} · {draft.status.replaceAll("_", " ")} · source {draftSource ?? "not reported"}
                  </p>
                  {allocations.length ? (
                    <>
                      <div className="chart-frame">
                        <ResponsiveContainer width="100%" height={280}>
                          <BarChart data={allocations} margin={{ top: 8, right: 12, bottom: 8, left: 0 }}>
                            <CartesianGrid vertical={false} stroke="#d6cec0" strokeDasharray="2 4" />
                            <XAxis dataKey="plotId" tickLine={false} axisLine={{ stroke: "#d6cec0" }} tick={{ fill: "#4a4640", fontSize: 11 }} />
                            <YAxis tickLine={false} axisLine={false} tick={{ fill: "#4a4640", fontSize: 11 }} unit=" m³" />
                            <Tooltip />
                            <Bar dataKey="demandM3" name="Requested" fill="#b9b09f" maxBarSize={24} />
                            <Bar dataKey="allocatedM3" name="Allocated" fill="#2f4a2b" maxBarSize={24} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                      <div className="data-table-wrap">
                        <table className="data-table">
                          <thead>
                            <tr><th>Plot</th><th>Crop</th><th className="table-number">Requested</th><th className="table-number">Allocated</th><th className="table-number">Coverage</th><th>Allocation</th></tr>
                          </thead>
                          <tbody>
                            {allocations.map((plot) => {
                              const percent = plot.demandM3 > 0
                                ? Math.min(100, (plot.allocatedM3 / plot.demandM3) * 100)
                                : 0;
                              return (
                                <tr key={plot.plotId}>
                                  <td>{plot.plotId}</td>
                                  <td>{plot.crop}</td>
                                  <td className="table-number">{formatM3(plot.demandM3)}</td>
                                  <td className="table-number">{formatM3(plot.allocatedM3)}</td>
                                  <td className="table-number">{plot.demandM3 > 0 ? `${percent.toFixed(1)}%` : "—"}</td>
                                  <td>
                                    <div className="progress-track" aria-label={`${percent.toFixed(1)} percent covered`}>
                                      <div className="progress-fill" style={{ width: `${percent}%` }} />
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  ) : (
                    <EmptyState title="The optimizer returned no plot rows">
                      Review the draft summary and source before publishing.
                    </EmptyState>
                  )}
                  {draft.status === "infeasible_fallback" ? (
                    <label className="field" style={{ marginTop: 18 }}>
                      <span>
                        <input
                          checked={approveEmergency}
                          onChange={(event) => setApproveEmergency(event.target.checked)}
                          type="checkbox"
                        />{" "}
                        I approve publishing this infeasible fallback plan as an emergency allocation.
                      </span>
                    </label>
                  ) : null}
                  <div className="form-actions">
                    <button
                      className="button button-primary"
                      disabled={saving || (draft.status === "infeasible_fallback" && !approveEmergency)}
                      onClick={publishDraft}
                      type="button"
                    >
                      {saving ? "Publishing…" : "Publish allocation"}
                    </button>
                  </div>
                </section>
              ) : null}
            </>
          ) : null}
        </>
      )}
    </>
  );
}
