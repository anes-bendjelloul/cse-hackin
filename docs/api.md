# API

The API listens on port `4000` by default. The irrigation endpoint calculates drafts from synthetic plot data. Other demonstration endpoints use mock data.

## `GET /api/health`

Returns `{ "status": "ok", "source": "mock" }`.

## `GET /api/farms`

Returns `{ "data": Farm[], "source": "mock" }`. The demo farm uses placeholder values.

## `POST /api/crops/recommend`

Request JSON:

```json
{
  "region": "Demo Region",
  "soilType": "Demo soil",
  "availableWaterM3": 120
}
```

Returns `{ "data": CropRecommendation[], "source": "mock" }`.

## `POST /api/irrigation/optimize`

Set `MANAGER_API_TOKEN` in the backend environment to a random secret of at least 32 characters. Send it in the `Authorization: Bearer <token>` header. Keep the credential with the manager. The demo uses one manager credential. There are no farmer accounts yet.

```json
{
  "poolId": "demo",
  "day": "2026-12-11",
  "availableWaterM3": 75,
  "minimumCoverage": 0.6
}
```

The server selects plots for the requested pool and day and uses their recorded priorities. The fixture assumes 4 mm/day reference ET, crop coefficient 1, zero effective rainfall and 80% irrigation efficiency. All three plots and their input values are synthetic.

The JSON envelope contains `source: "synthetic"` and `data` conforming to the shared `IrrigationDraft` type. Every success is a draft. At 75 m³ the plot allocations are 39, 21 and 15 m³. At 50 m³ the status is `infeasible_fallback` and the proposed volumes are 20, 17.5 and 12.5 m³. A fallback requires manager review. This endpoint never publishes.

Invalid requests return 400, missing or invalid credentials return 401, an unknown pool/day returns 404, and missing manager configuration returns 503.

## `GET /api/monitoring/ndvi`

Returns `{ "data": NDVIResult[], "source": "mock" }`. Values and dates are explicitly illustrative placeholders.

Invalid request bodies return HTTP `400` with a JSON error message and validation details. Unexpected errors return HTTP `500`.
