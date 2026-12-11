"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FarmMap } from "@/components/FarmMap";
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
  createPlot,
  getFarms,
  getPoolPlots,
  getPoolUsers,
  getPools,
  savePlotLocation,
  updatePlot,
} from "@/services/api";
import type { Farm, RegisteredPlot, ResourcePool } from "@/types";
import type { PoolMember } from "@/services/api";

interface PlotForm {
  poolId: string;
  crop: string;
  areaHa: string;
  efficiency: string;
  active: boolean;
  farmerId: string;
  latitude: string;
  longitude: string;
}

const blankForm: PlotForm = {
  poolId: "",
  crop: "",
  areaHa: "",
  efficiency: "",
  active: true,
  farmerId: "",
  latitude: "",
  longitude: "",
};

function failureMessage(error: unknown) {
  return error instanceof Error ? error.message : "The request could not be completed.";
}

export default function FarmsPage() {
  const { ready, token, user } = useAuth();
  const [farms, setFarms] = useState<Farm[]>([]);
  const [pools, setPools] = useState<ResourcePool[]>([]);
  const [plots, setPlots] = useState<Record<string, RegisteredPlot>>({});
  const [farmers, setFarmers] = useState<
    Record<string, Array<Pick<PoolMember, "id" | "name">>>
  >({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [regionFilter, setRegionFilter] = useState("");
  const [cropFilter, setCropFilter] = useState("");
  const [editing, setEditing] = useState<Farm | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<PlotForm>(blankForm);
  const [saving, setSaving] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const reload = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setLoadError(null);
    try {
      const [farmResponse, poolResponse] = await Promise.all([
        getFarms(token),
        getPools(token),
      ]);
      const poolList = poolResponse.data;
      const plotResponses = await Promise.all(
        poolList.map((pool) => getPoolPlots(token, pool.id)),
      );
      const plotIndex: Record<string, RegisteredPlot> = {};
      for (const response of plotResponses) {
        for (const plot of response.data) plotIndex[plot.plotId] = plot;
      }

      const farmerIndex: Record<
        string,
        Array<Pick<PoolMember, "id" | "name">>
      > = {};
      if (user?.role === "manager") {
        const userResponses = await Promise.all(
          poolList.map((pool) => getPoolUsers(token, pool.id)),
        );
        userResponses.forEach((response, index) => {
          farmerIndex[poolList[index].id] = response.data
            .filter((member) => member.role === "farmer" && member.active !== false)
            .map(({ id, name }) => ({ id, name }));
        });
      }

      setFarms(farmResponse.data);
      setPools(poolList);
      setPlots(plotIndex);
      setFarmers(farmerIndex);
      setForm((current) => ({
        ...current,
        poolId: current.poolId || poolList[0]?.id || "",
      }));
    } catch (error) {
      setLoadError(failureMessage(error));
    } finally {
      setLoading(false);
    }
  }, [token, user?.role]);

  useEffect(() => {
    if (!ready) return;
    if (!token) {
      setLoading(false);
      setFarms([]);
      setPools([]);
      return;
    }
    void reload();
  }, [ready, token, reloadKey, reload]);

  const regions = useMemo(
    () => [...new Set(farms.map((farm) => farm.region).filter((value): value is string => Boolean(value)))].sort(),
    [farms],
  );
  const crops = useMemo(
    () => [...new Set(farms.map((farm) => farm.crop))].sort(),
    [farms],
  );
  const filteredFarms = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return farms.filter((farm) => {
      const matchesSearch =
        !query ||
        [farm.name, farm.crop, farm.plotId, farm.region ?? ""]
          .some((value) => value.toLocaleLowerCase().includes(query));
      return (
        matchesSearch &&
        (!regionFilter || farm.region === regionFilter) &&
        (!cropFilter || farm.crop === cropFilter)
      );
    });
  }, [farms, search, regionFilter, cropFilter]);

  const totalArea = farms.reduce((sum, farm) => sum + farm.areaHectares, 0);

  function startCreate() {
    setEditing(null);
    setFormOpen(true);
    setForm({ ...blankForm, poolId: pools[0]?.id ?? "" });
    setMutationError(null);
    setNotice(null);
  }

  function startEdit(farm: Farm) {
    const plot = plots[farm.plotId];
    setEditing(farm);
    setFormOpen(true);
    setForm({
      poolId: farm.poolId,
      crop: farm.crop,
      areaHa: String(farm.areaHectares),
      efficiency: plot ? String(plot.efficiency) : "",
      active: farm.active,
      farmerId: farm.farmerId,
      latitude: farm.latitude === null ? "" : String(farm.latitude),
      longitude: farm.longitude === null ? "" : String(farm.longitude),
    });
    setMutationError(null);
    setNotice(null);
  }

  function cancelForm() {
    setEditing(null);
    setFormOpen(false);
    setForm({ ...blankForm, poolId: pools[0]?.id ?? "" });
    setMutationError(null);
  }

  async function submitPlot(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setMutationError(null);
    setNotice(null);

    const areaHa = Number(form.areaHa);
    const efficiency = Number(form.efficiency);
    if (!form.crop.trim()) {
      setMutationError("Enter the crop recorded for this plot.");
      return;
    }
    if (!Number.isFinite(areaHa) || areaHa < 0) {
      setMutationError("Area must be a non-negative number of hectares.");
      return;
    }
    if (!Number.isFinite(efficiency) || efficiency <= 0 || efficiency > 1) {
      setMutationError("Irrigation efficiency must be greater than 0 and at most 1.");
      return;
    }
    const hasLatitude = form.latitude.trim() !== "";
    const hasLongitude = form.longitude.trim() !== "";
    if (hasLatitude !== hasLongitude) {
      setMutationError("Enter both latitude and longitude, or leave both blank.");
      return;
    }
    const latitude = hasLatitude ? Number(form.latitude) : null;
    const longitude = hasLongitude ? Number(form.longitude) : null;
    if (
      hasLatitude &&
      (!Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude! < -90 ||
        latitude! > 90 ||
        longitude! < -180 ||
        longitude! > 180)
    ) {
      setMutationError("Coordinates must be valid latitude/longitude values.");
      return;
    }
    if (!editing && user?.role === "manager" && !form.farmerId) {
      setMutationError("Select the farmer who owns this plot.");
      return;
    }
    if (editing && editing.active && !form.active && !window.confirm("Deactivate this plot? It will no longer be eligible for irrigation demand.")) {
      return;
    }

    setSaving(true);
    try {
      const payload = {
        crop: form.crop.trim(),
        areaHa,
        efficiency,
        active: form.active,
      };
      let plotId = editing?.plotId;
      if (editing) {
        await updatePlot(token, editing.plotId, payload);
      } else {
        const created = await createPlot(token, form.poolId, {
          ...payload,
          ...(user?.role === "manager" ? { farmerId: form.farmerId } : {}),
        });
        plotId = created.data.plotId;
      }

      let locationWarning: string | null = null;
      if (plotId && latitude !== null && longitude !== null) {
        try {
          await savePlotLocation(token, plotId, { latitude, longitude });
        } catch (locationError) {
          locationWarning = `Plot saved, but its coordinates were not saved: ${failureMessage(locationError)}`;
        }
      }
      setNotice(locationWarning ?? (editing ? "Plot details saved." : "Plot registered."));
      setEditing(null);
      setFormOpen(false);
      setForm({ ...blankForm, poolId: pools[0]?.id ?? "" });
      setReloadKey((value) => value + 1);
    } catch (error) {
      setMutationError(failureMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="Farmer workspace"
        title="My plots"
        description="Review registered plots, saved locations and crop records. Names and editable fields follow the backend’s registered-plot contract."
        action={
          token ? (
            <button className="button button-primary" onClick={startCreate} type="button">
              Add a plot
            </button>
          ) : null
        }
      />

      {!token ? (
        <EmptyState title="Connect your backend account">
          Add an API credential from the connection menu to load the plots
          assigned to your account.
        </EmptyState>
      ) : loading ? (
        <LoadingState label="Loading plots and resource pools…" />
      ) : loadError ? (
        <Message tone="error">{loadError}</Message>
      ) : (
        <>
          {notice ? <Message tone="success">{notice}</Message> : null}
          <MetricStrip
            items={[
              { label: "Registered plots", value: String(farms.length) },
              {
                label: "Recorded area",
                value: `${totalArea.toLocaleString(undefined, { maximumFractionDigits: 2 })} ha`,
              },
              {
                label: "Saved locations",
                value: `${farms.filter((farm) => farm.latitude !== null && farm.longitude !== null).length}`,
                tone: "olive",
              },
            ]}
          />

          {pools.length === 0 ? (
            <EmptyState title="No resource pools are assigned">
              Your account needs to be a member of a resource pool before plots
              can be listed or registered.
            </EmptyState>
          ) : null}

          {formOpen && pools.length > 0 ? (
            <section className="panel" aria-labelledby="plot-form-title">
              <h2 className="panel-heading font-display" id="plot-form-title">
                {editing ? "Edit plot" : "Add a plot"}
              </h2>
              <form className="form-grid" onSubmit={submitPlot}>
                {!editing ? (
                  <label className="field">
                    <span className="field-label">Resource pool</span>
                    <select
                      className="input-control"
                      onChange={(event) => setForm({ ...form, poolId: event.target.value })}
                      required
                      value={form.poolId}
                    >
                      {pools.map((pool) => (
                        <option key={pool.id} value={pool.id}>{pool.name}</option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <div className="field">
                    <span className="field-label">Plot ID</span>
                    <span>{editing.plotId}</span>
                  </div>
                )}
                <label className="field">
                  <span className="field-label">Crop</span>
                  <input
                    className="input-control"
                    onChange={(event) => setForm({ ...form, crop: event.target.value })}
                    required
                    value={form.crop}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Area (hectares)</span>
                  <input
                    className="input-control"
                    min="0"
                    onChange={(event) => setForm({ ...form, areaHa: event.target.value })}
                    required
                    step="any"
                    type="number"
                    value={form.areaHa}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Irrigation efficiency</span>
                  <input
                    className="input-control"
                    max="1"
                    min="0.01"
                    onChange={(event) => setForm({ ...form, efficiency: event.target.value })}
                    required
                    step="0.01"
                    type="number"
                    value={form.efficiency}
                  />
                  <span className="field-hint">Enter a ratio from 0 to 1.</span>
                </label>
                {!editing && user?.role === "manager" ? (
                  <label className="field">
                    <span className="field-label">Plot owner</span>
                    <select
                      className="input-control"
                      onChange={(event) => setForm({ ...form, farmerId: event.target.value })}
                      required
                      value={form.farmerId}
                    >
                      <option value="">Select a farmer</option>
                      {(farmers[form.poolId] ?? []).map((farmer) => (
                        <option key={farmer.id} value={farmer.id}>{farmer.name}</option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <label className="field">
                  <span className="field-label">Latitude (optional)</span>
                  <input
                    className="input-control"
                    max="90"
                    min="-90"
                    onChange={(event) => setForm({ ...form, latitude: event.target.value })}
                    step="any"
                    type="number"
                    value={form.latitude}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Longitude (optional)</span>
                  <input
                    className="input-control"
                    max="180"
                    min="-180"
                    onChange={(event) => setForm({ ...form, longitude: event.target.value })}
                    step="any"
                    type="number"
                    value={form.longitude}
                  />
                </label>
                <label className="field" style={{ alignSelf: "end" }}>
                  <span className="field-label">Status</span>
                  <span>
                    <input
                      checked={form.active}
                      onChange={(event) => setForm({ ...form, active: event.target.checked })}
                      type="checkbox"
                    />{" "}
                    Active plot
                  </span>
                </label>
                <div className="field-hint" style={{ gridColumn: "1 / -1" }}>
                  The API creates the plot name from its owner and generated ID.
                  Region and soil details are saved separately through crop conditions.
                  There is no delete endpoint; deactivate a plot to retire it.
                </div>
                {mutationError ? (
                  <p className="form-error" role="alert" style={{ gridColumn: "1 / -1" }}>
                    {mutationError}
                  </p>
                ) : null}
                <div className="form-actions" style={{ gridColumn: "1 / -1" }}>
                  <button className="button button-primary" disabled={saving} type="submit">
                    {saving ? "Saving…" : "Save plot"}
                  </button>
                  <button className="button button-secondary" onClick={cancelForm} type="button">
                    Cancel
                  </button>
                </div>
              </form>
            </section>
          ) : null}

          {mutationError && !editing ? <Message tone="error">{mutationError}</Message> : null}

          <div className="plot-layout">
            <section>
              <SectionHeading title="Registered plots" />
              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Search plots</span>
                  <input
                    className="input-control"
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Name, crop, ID or wilaya"
                    value={search}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Wilaya</span>
                  <select
                    className="input-control"
                    onChange={(event) => setRegionFilter(event.target.value)}
                    value={regionFilter}
                  >
                    <option value="">All recorded regions</option>
                    {regions.map((region) => <option key={region}>{region}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Crop</span>
                  <select
                    className="input-control"
                    onChange={(event) => setCropFilter(event.target.value)}
                    value={cropFilter}
                  >
                    <option value="">All crops</option>
                    {crops.map((crop) => <option key={crop}>{crop}</option>)}
                  </select>
                </label>
              </div>
              {filteredFarms.length ? (
                <div className="data-table-wrap" style={{ marginTop: 16 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Plot</th>
                        <th>Wilaya</th>
                        <th>Crop</th>
                        <th className="table-number">Area (ha)</th>
                        <th>Status</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {filteredFarms.map((farm) => (
                        <tr key={farm.plotId}>
                          <td>
                            <strong>{farm.name}</strong>
                            <span className="field-hint" style={{ display: "block" }}>{farm.plotId}</span>
                          </td>
                          <td>{farm.region ?? "Not recorded"}</td>
                          <td>{farm.crop}</td>
                          <td className="table-number">
                            {farm.areaHectares.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                          </td>
                          <td>
                            <span className={`status-pill ${farm.active ? "status-pill-olive" : ""}`}>
                              {farm.active ? "Active" : "Inactive"}
                            </span>
                          </td>
                          <td className="table-number">
                            <button className="inline-link" onClick={() => startEdit(farm)} type="button">
                              Edit
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState title={farms.length ? "No plots match those filters" : "No plots registered"}>
                  {farms.length
                    ? "Adjust the search text or filters to see other plots."
                    : "Add a plot using the fields supported by the registered-plot API."}
                </EmptyState>
              )}
            </section>
            <section>
              <SectionHeading title="Plot locations" />
              <FarmMap farms={farms} />
              <p className="field-hint">
                Coordinates are optional and saved through the climate location
                endpoint. Missing coordinates are not inferred.
              </p>
            </section>
          </div>
        </>
      )}
    </>
  );
}
