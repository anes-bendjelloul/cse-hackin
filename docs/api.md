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

The JSON envelope contains `source: "synthetic"` and `data` conforming to the shared `IrrigationDraft` type. Every success is a draft. At 75 mÂ³ the plot allocations are 39, 21 and 15 mÂ³. At 50 mÂ³ the status is `infeasible_fallback` and the proposed volumes are 20, 17.5 and 12.5 mÂ³. A fallback requires manager review. This endpoint never publishes.

Invalid requests return 400, missing or invalid credentials return 401, an unknown pool/day returns 404, and missing manager configuration returns 503.

## `GET /api/monitoring/ndvi`

Returns `{ "data": NDVIResult[], "source": "mock" }`. Values and dates are explicitly illustrative placeholders.

Invalid request bodies return HTTP `400` with a JSON error message and validation details. Unexpected errors return HTTP `500`.

## Manager publication

Optimization now returns a persistent `data.draftId`. Review the plan and send
`POST /api/irrigation/drafts/{draftId}/publish` with the manager bearer credential
and a JSON body of `{}`. For an emergency fallback, send `{"approveEmergency":true}`
after reviewing the unmet minimum. The receipt includes the draft ID, pool, day,
publication timestamp and emergency approval. Repeating a successful publication
returns its original receipt, even after a replacement has been published.

A new calculation supersedes earlier unpublished drafts for that pool and day.
A superseded draft, changed plot inputs or missing emergency approval returns
409. A published quota stays visible until the manager publishes a replacement.

## Farmer quota lookup

Set a separate random bearer credential of at least 32 characters in the backend
environment for each participating demo farmer using `F01_API_TOKEN`,
`F02_API_TOKEN` and `F03_API_TOKEN`. Credentials must be distinct from each other
and from the manager credential.

`GET /api/irrigation/quotas/me?poolId=demo&day=2026-12-11` uses the bearer
credential to identify the caller. It returns `data: null` before publication or
when the caller has no allocation. Once published, the response includes the
caller's plot quotas, total and publication receipt. Supplying a farmer ID as a
query parameter returns 400.

Drafts and assignments persist in `backend/aquaquota.sqlite`. For deployment,
set `AQUAQUOTA_DB_PATH` to a writable file on persistent storage. The backend
requires Node.js 24 or newer.
