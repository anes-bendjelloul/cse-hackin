"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { FarmMap } from "@/components/FarmMap";
import { useAuth } from "@/components/AuthProvider";
import { EmptyState, LoadingState, MetricStrip, PageHeading, SectionHeading, Message } from "@/components/ui";
import { getFarms } from "@/services/api";
import type { Farm } from "@/types";

export default function DashboardPage() {
  const { ready, token } = useAuth();
  const [farms, setFarms] = useState<Farm[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    if (!token) {
      setLoading(false);
      setFarms([]);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);
    getFarms(token)
      .then(({ data }) => {
        if (active) setFarms(data);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load registered plots.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [ready, token]);

  const areaByCrop = useMemo(() => {
    const totals = new Map<string, number>();
    for (const farm of farms) {
      totals.set(farm.crop, (totals.get(farm.crop) ?? 0) + farm.areaHectares);
    }
    return [...totals].map(([crop, areaHectares]) => ({
      crop,
      areaHectares: Number(areaHectares.toFixed(2)),
    }));
  }, [farms]);

  const locatedCount = farms.filter(
    (farm) => farm.latitude !== null && farm.longitude !== null,
  ).length;
  const totalArea = farms.reduce((sum, farm) => sum + farm.areaHectares, 0);

  return (
    <>
      <PageHeading
        eyebrow="DZAgri workspace"
        title="Regional dashboard"
        description="A clear view of the plot records available to your API credential."
        action={
          <a className="button button-secondary" href="/dashboard/farms">
            Manage plots
          </a>
        }
      />

      {!token ? (
        <EmptyState title="Connect your backend account">
          Add the bearer credential issued by your administrator from the
          connection menu above. Dashboard values are derived from your
          registered plots; no sample statistics are substituted.
        </EmptyState>
      ) : loading ? (
        <LoadingState label="Loading your registered plots…" />
      ) : error ? (
        <Message tone="error">{error}</Message>
      ) : (
        <>
          <MetricStrip
            items={[
              { label: "Registered plots", value: String(farms.length) },
              {
                label: "Recorded agricultural area",
                value: `${totalArea.toLocaleString(undefined, { maximumFractionDigits: 2 })} ha`,
              },
              {
                label: "Plots with saved coordinates",
                value: `${locatedCount} / ${farms.length}`,
                tone: "olive",
              },
              {
                label: "Water allocation",
                value: "Not available",
                note: "No aggregate dashboard endpoint is provided",
              },
            ]}
          />
          {farms.length === 0 ? (
            <EmptyState title="No plots are registered yet">
              Add a plot from My plots, or ask your manager to assign your
              account to a resource pool.
            </EmptyState>
          ) : (
            <>
              <div className="dashboard-columns">
                <section>
                  <SectionHeading title="Geographic overview" />
                  <FarmMap farms={farms} />
                  {locatedCount === 0 ? (
                    <p className="field-hint">
                      This map is centered on Algeria. Plot markers appear only
                      after coordinates are saved through the climate location
                      API.
                    </p>
                  ) : null}
                </section>
                <section>
                  <SectionHeading title="Area by crop" />
                  {areaByCrop.length ? (
                    <div className="chart-frame">
                      <ResponsiveContainer width="100%" height={280}>
                        <BarChart
                          data={areaByCrop}
                          layout="vertical"
                          margin={{ top: 4, right: 12, bottom: 4, left: 8 }}
                        >
                          <CartesianGrid
                            horizontal={false}
                            stroke="#d6cec0"
                            strokeDasharray="2 4"
                          />
                          <XAxis
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: "#4a4640", fontSize: 11 }}
                            type="number"
                            unit=" ha"
                          />
                          <YAxis
                            axisLine={false}
                            dataKey="crop"
                            tickLine={false}
                            tick={{ fill: "#4a4640", fontSize: 12 }}
                            type="category"
                            width={82}
                          />
                          <Tooltip
                            contentStyle={{
                              background: "#f4efe6",
                              border: "1px solid #d6cec0",
                              borderRadius: 0,
                            }}
                            formatter={(value) => [`${value} ha`, "Recorded area"]}
                          />
                          <Bar
                            dataKey="areaHectares"
                            fill="#2f4a2b"
                            maxBarSize={20}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <EmptyState title="No crop area to chart">
                      Crop distribution appears when plot records are available.
                    </EmptyState>
                  )}
                  <p className="field-hint">
                    Totals are calculated from the plot records returned by
                    <code> GET /api/farms</code>.
                  </p>
                </section>
              </div>
              <section>
                <SectionHeading title="Registered plots" />
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Plot</th>
                        <th>Wilaya</th>
                        <th>Crop</th>
                        <th className="table-number">Area (ha)</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {farms.slice(0, 8).map((farm) => (
                        <tr key={farm.plotId}>
                          <td>{farm.name}</td>
                          <td>{farm.region ?? "Not recorded"}</td>
                          <td>{farm.crop}</td>
                          <td className="table-number">
                            {farm.areaHectares.toLocaleString(undefined, {
                              maximumFractionDigits: 2,
                            })}
                          </td>
                          <td>
                            <span
                              className={`status-pill ${farm.active ? "status-pill-olive" : ""}`}
                            >
                              {farm.active ? "Active" : "Inactive"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {farms.length > 8 ? (
                  <p className="field-hint">
                    Showing 8 of {farms.length} plots.{" "}
                    <a className="inline-link" href="/dashboard/farms">
                      View all plots
                    </a>
                  </p>
                ) : null}
              </section>
            </>
          )}
          <Message tone="info">
            Daily water demand, policy and allocations are available on the
            Water page when your account has manager access. The backend does
            not expose recent-activity or aggregate dashboard-statistics APIs.
          </Message>
        </>
      )}
    </>
  );
}
