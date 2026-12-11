# API

The API listens on port `4000` by default. All responses are mock data and include a `source: "mock"` label. No real farm, satellite, or optimization data is provided.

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

Request JSON:

```json
{
  "allocations": [
    {
      "farmId": "demo-farm-1",
      "crop": "Demo crop",
      "requestedWaterM3": 100,
      "priority": 1
    }
  ]
}
```

Returns `{ "data": IrrigationAllocation[], "source": "mock" }`. The response echoes the requested allocations and makes no optimization claim.

## `GET /api/monitoring/ndvi`

Returns `{ "data": NDVIResult[], "source": "mock" }`. Values and dates are explicitly illustrative placeholders.

Invalid request bodies return HTTP `400` with a JSON error message and validation details. Unexpected errors return HTTP `500`.
