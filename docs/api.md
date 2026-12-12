# API

The API listens on port `4000` by default. Crop and irrigation endpoints evaluate stored inputs. NDVI monitoring serves prepared Copernicus Browser images and can optionally retrieve live Sentinel-2 data through the backend.

## `GET /api/health`

Returns `{ "status": "ok", "source": "mock" }`.

## `GET /api/farms`

Requires a user bearer credential. Returns `{ "data": Farm[], "source": "stored" }`.
Each item maps to a registered plot. Farmers see owned plots; managers see
plots in assigned pools. Missing location, region and soil type are null.
The legacy undated `availableWaterM3` field is null; dated allocations are
available through the quota endpoints.

## Crop recommendation backend

Crop routes use the same per-user bearer credentials as AquaQuota. Farmers can
access their own plots and assigned managers can inspect plots in their pools.
Responses use `Cache-Control: private, no-store`.

| Method and path | Purpose |
|---|---|
| GET /api/crops/catalog | Retrieve crop profile values, versions and sources |
| PUT /api/crops/plots/:plotId/conditions | Store sourced soil conditions and local planting windows |
| GET /api/crops/plots/:plotId/conditions | Read current conditions and revision |
| POST /api/crops/recommend | Save a suitability assessment |
| GET /api/crops/assessments/:assessmentId | Read assessment, original snapshot and selection receipt |
| POST /api/crops/assessments/:assessmentId/select | Owner saves an eligible crop as a planned planting |
| GET /api/crops/plots/:plotId/planting | Read currently active crop, planting date and originating assessment |

Store a plot's conditions before assessment. This example is synthetic:

```json
{
  "region": "Demo region",
  "soilPh": 6,
  "drainage": "well_drained",
  "observedAt": "2026-12-11",
  "source": "Synthetic demonstration",
  "assumptions": "Illustrative soil and local calendar",
  "plantingWindows": [
    {"cropId":"tomato","start":"2027-01-01","end":"2027-03-01","source":"Synthetic local calendar"},
    {"cropId":"potato","start":"2027-01-01","end":"2027-03-01","source":"Synthetic local calendar"},
    {"cropId":"wheat","start":"2027-01-01","end":"2027-03-01","source":"Synthetic local calendar"}
  ]
}
```

Drainage is `well_drained`, `waterlogged` or `unknown`. Soil pH and drainage may
be omitted, producing explicit missing-data results. Windows use inclusive ISO
dates. They are local planning inputs and must be sourced for the actual region.
The region label itself does not determine suitability.

Request an assessment:

```json
{
  "plotId":"P01",
  "plantingDate":"2027-02-01",
  "assessmentEnd":"2027-08-01",
  "climate":{
    "periodStart":"2027-02-01",
    "periodEnd":"2027-08-01",
    "meanTemperatureC":19,
    "source":"Synthetic planning climate"
  }
}
```

The response envelope contains `source: "rule_based"` and a `CropAssessment`.
The saved snapshot contains plot area, efficiency, cultivated crop, soil data,
source labels, condition revision and pool revision. The assessment stores its
request, profile versions, model version and criterion explanations.

### Suitability rules

The initial catalog covers general open-field tomato, potato and spring-type
wheat profiles. It evaluates five criteria with equal weight: soil pH,
temperature, drainage, local planting window and growing-period length.
The growing period is the date difference in days between planting and
assessment end. These generic minimum durations do not predict a harvest date.

A crop outside a recorded local window or with too few modeled growing days is
`unsuitable`. Missing required criteria produce `insufficient_data` unless
a known constraint already fails. Scores are null whenever required data is
missing. A value outside a preferred pH/temperature band or waterlogged drainage
produces `conditional`. These preferences are not universal crop survival limits.

Scores equal 100 times passed criteria divided by five. Water has a separate
assessment and does not change the criterion score. Unassessed water or a
volume shortfall keeps an otherwise passing crop conditional. Candidate ordering
uses status first, then score, then stable crop ID. Thus a score of 100 can
coexist with conditional status when seasonal water has not been assessed.

The source catalog and scope assumptions are documented in
[crop-profiles.md](crop-profiles.md). Local cultivar, frost, salinity, pests,
stage-specific temperatures and delivery schedules remain outside this first
assessment model. All candidates carry those limitations.

### Optional water comparison

The old undated `availableWaterM3` request is rejected by the crop endpoint.
AquaQuota continues to accept it with its explicit pool and day.

Add both a plot supply estimate and crop-specific gross irrigation demand
estimates when available:

```json
{
  "waterAvailability":{
    "periodStart":"2027-02-01","periodEnd":"2027-08-01",
    "scope":"plot","boundary":"gross_irrigation",
    "volumeM3":1000,"source":"Manager seasonal estimate"
  },
  "waterDemandEstimates":[{
    "cropId":"tomato",
    "periodStart":"2027-02-01","periodEnd":"2027-08-01",
    "scope":"plot","boundary":"gross_irrigation",
    "volumeM3":3000,"source":"Reviewed demand estimate for this plot and period"
  }]
}
```

Merge these fields into the assessment request. Volumes refer to the requested
plot and its saved area. Both periods must match the planting date and assessment
end exactly. The ratio is supply divided by demand, so this example returns
approximately 0.3333 for tomato. Values above 1 indicate surplus volume.
Missing or mismatched estimates return `unassessed` with reasons.
Zero demand returns `no_irrigation_demand` and a null ratio.

Seasonal demand can be supplied explicitly or calculated by the climate
scenario endpoints below. Daily quotas are never extrapolated to seasonal supply.
Delivery timing remains unassessed even when total volume is covered.

### Explicit crop selection and irrigation handoff

Only the owner can send:

```json
{"cropId":"wheat","acknowledgeLimitations":true}
```

to `POST /api/crops/assessments/:assessmentId/select`.
The candidate must have a complete assessment and suitable or conditional
status. The endpoint checks the saved plot/conditions/pool snapshot and catalog
versions before accepting it. The acknowledgement confirms the profile
assumptions and any conditional assessment.

Selection saves a planned planting and its stage schedule. Current crop and
daily irrigation inputs remain valid until explicit activation. The receipt
includes `plantingId` and `status: "planned"`.

Use `POST /api/crops/plantings/:plantingId/activate` with `{}` as the owner on
or after the planned date. Activation checks current plot and condition data,
completes any preceding active planting, changes the current crop, and clears
daily inputs from the new planting date onward. Earlier daily records and
published quotas remain historical records. Repeated activation is idempotent.
A changed plot or soil assessment requires reassessment before activation.

Cancel a planned crop using `POST /api/crops/plantings/:plantingId/cancel`.
Complete an active crop using `POST /api/crops/plantings/:plantingId/complete`.
Both accept `{}` and are repeatable. Completion marks the plot fallow and clears
current/future demand inputs. Fallow plots are excluded from irrigation demand
and priority-policy membership until another crop is activated.

Existing crops with no planting date can be registered through
`POST /api/crops/plots/:plotId/planting/establish` using
`{"plantingDate":"2026-12-01","acknowledgeAssumptions":true}`.
Only the owner can establish or activate a planting.

Earlier active planting records are migrated into lifecycle history. Legacy
future selections become planned. Their prior crop is restored when recorded in
the original assessment snapshot. Daily inputs already deleted by the older
implementation need to be supplied or generated again.

`GET /api/crops/plots/:plotId/plantings` returns lifecycle history.
`GET /api/crops/plots/:plotId/stage/:day` returns active crop age, stage and Kc.
Assigned managers can replace the reviewed schedule using
`PUT /api/crops/plantings/:plantingId/schedule` with:

```json
{
  "days":[15,25,50,30],
  "kc":[0.35,0.75,1.15,0.45],
  "source":"FAO generic wheat schedule, locally reviewed",
  "assumptions":"Sown crop; stage lengths reviewed for the selected cultivar"
}
```

The four entries represent initial, development, mid-season and late-season.
Days must be positive integers totaling at most 366. An active schedule change
invalidates its daily demand inputs and pending allocation drafts.

`GET /api/crops/plots/:plotId/assessments?limit=20&before=123` lists saved
recommendations for an accessible plot. The response provides `nextCursor`.
Use the assessment ID with the existing detail endpoint to reopen its full
snapshot, explanations and selection receipt.

Run `npm run test:crops -w @dzagri/backend` for the crop HTTP tests.
The existing full backend suite also includes them.

## AquaQuota backend

All paths below are relative to `/api/irrigation`. Authenticated responses use
`Cache-Control: private, no-store`. Send a bearer credential through the
`Authorization` header. Quota volumes are cubic metres for the specified day.

### Startup and identity

Use Node.js 24 or newer. Set `MANAGER_API_TOKEN` to a random secret of at least
32 characters before the first startup. This creates the initial persisted user
`manager`. The database stores SHA-256 hashes of credentials. Newly provisioned
users receive cryptographically random credentials that are returned once.

`AQUAQUOTA_SEED_DEMO=true` inserts the labeled example once. Its pool is `demo`,
date is `2026-12-11`, farmers are F01/F02/F03 and plots are P01/P02/P03.
Optional `F01_API_TOKEN`, `F02_API_TOKEN`, `F03_API_TOKEN` initialize the demo
farmers on first seeding. A manager can issue a farmer credential later.
Set `AQUAQUOTA_SEED_DEMO=false` to start with an empty set of resource pools.

`AQUAQUOTA_DB_PATH` selects the SQLite file. Its parent directory must exist.
The default is `backend/aquaquota.sqlite`. Back up the database as application
state. Startup migrates older draft tables by adding snapshot and actor columns.
Previously published quotas remain readable. Unpublished legacy drafts require
recalculation because they lack revision snapshots.

Environment credentials bootstrap identities once. Changing an environment
token after startup does not reset a rotated or revoked credential.

| Method and path | Caller | Behavior |
|---|---|---|
| GET /me | User | Caller identity and role |
| POST /credentials/rotate | User | Replace own credential and return its replacement |
| POST /credentials/revoke | User | Revoke own credential immediately |
| GET /pools | User | List pools assigned to caller |
| POST /pools | Manager | Create a pool with `{name}`; creator becomes a member |
| PUT /pools/:poolId | Assigned manager | Rename the pool with `{name}` |
| GET /pools/:poolId/users | Assigned manager | List members without credentials |
| POST /pools/:poolId/users | Assigned manager | Create user using `{name,role}` and return ID and credential |
| POST /pools/:poolId/members/:userId | Assigned manager | Add an existing user already sharing a pool with this manager |
| POST /pools/:poolId/users/:userId/revoke | Assigned manager | Remove farmer membership and deactivate their plots in this pool |
| POST /pools/:poolId/users/:userId/credential | Assigned manager | Issue a replacement farmer credential |

Roles are `manager` and `farmer`. Credential recovery requires the issuing
manager to be a member of every pool assigned to that farmer. A manager rotates
or revokes their own credential. Losing every manager credential requires
operator recovery of the identity store. This prototype has no password login
or email recovery flow. Credential delivery to the intended user is an
administrative step.

### Registered plots

| Method and path | Caller | Behavior |
|---|---|---|
| GET /pools/:poolId/plots | Member | Manager sees all plots, farmer sees owned plots |
| POST /pools/:poolId/plots | Member | Create a plot |
| PUT /plots/:plotId | Owner or assigned manager | Replace editable plot values |

Create or update body:

```json
{
  "crop": "tomato",
  "areaHa": 0.8,
  "efficiency": 0.8,
  "active": true
}
```

A manager creating a plot includes `farmerId`. A farmer's own identity is the
default owner. A plot's owner and pool are fixed after creation. To retire a
plot, set `active: false`. Changing its crop clears its daily crop-coefficient
inputs so the manager must supply appropriate inputs again.

### Daily demand inputs

`PUT /plots/:plotId/demand/:day` requires an assigned manager and an ISO date.

```json
{
  "cropCoefficient": 1,
  "referenceEtMm": 4,
  "effectiveRainMm": 0,
  "source": "synthetic",
  "assumptions": "Report demonstration, effective rainfall assumed zero"
}
```

`GET /pools/:poolId/demand/:day` returns the active plots with source labels,
estimated demands, farmer totals and regional demand. Missing inputs return 422
with the affected plot IDs. Demand is calculated automatically from the stored
inputs. Weather retrieval and crop coefficient sourcing can be supplied by
upstream modules through the input endpoint.

### Daily budgets and priorities

Use `PUT /pools/:poolId/policies/:day` as an assigned manager.

```json
{
  "availableWaterM3": 75,
  "minimumCoverage": 0.6,
  "priorities": {"P01": 3, "P02": 2, "P03": 1}
}
```

Supply exactly one positive priority for every active plot. Use the returned plot
IDs for newly registered plots. `GET /pools/:poolId/policies/:day` returns the
stored settings and revision. Updating a policy increments its revision.

### Calculate, inspect and publish

`POST /optimize` requires an assigned manager.

```json
{"poolId":"demo","day":"2026-12-11"}
```

The service loads the saved daily policy and eligible plot inputs inside a
transaction. The original request fields `availableWaterM3` and
`minimumCoverage` remain supported as optional overrides. An override updates
the stored policy revision atomically with the calculation.

The response contains `data` with the saved `draftId`, plot and farmer
allocations, modeled demand, unused supply, unmet demand, weighted shortage and
proportional baseline objective. `source` identifies the pool as `synthetic`
or `configured`. Individual input sources are preserved in the snapshot.

| Method and path | Caller | Behavior |
|---|---|---|
| GET /drafts?poolId=...&day=... | Assigned manager | List latest 100 draft metadata records |
| GET /drafts/:draftId | Assigned manager | Retrieve plan, input snapshot, revisions and actor details |
| POST /drafts/:draftId/publish | Assigned manager | Publish reviewed plan |
| GET /pools/:poolId/publications/:day | Assigned manager | Latest published regional plan and receipt |
| GET /pools/:poolId/audit | Assigned manager | Latest 100 audit events |
| GET /quotas/me?poolId=...&day=... | Farmer member | Own published plot quotas and aggregate |

For older draft metadata pass `before` equal to the last returned `cursor`.
For older audit events pass `before` equal to the last returned event `id`.

Publication accepts `{}`. For `infeasible_fallback`, the manager must explicitly
send `{"approveEmergency":true}`. No allocation is assigned during calculation.
Publication rejects a draft when newer calculations, plot revisions, daily input
revisions or daily policy revisions invalidate its saved snapshot. Plot or
demand edits conservatively invalidate pending drafts across that pool's dates.

Repeated publication returns the original receipt. Publishing a historical
receipt does not replace the newer assignment. Publication runs in a SQLite
write transaction and records a single audit event.

The farmer endpoint returns `data: null` before publication. The current quota
remains visible while replacement drafts await review. The farmer's identity
comes from their credential. Extra query fields such as `farmerId` are rejected.

For the seeded scenario, 75 cubic metres at 60% minimum coverage produces
39, 21 and 15 cubic metres. A 50-cubic-metre budget produces an emergency
proposal of 20, 17.5 and 12.5.

### Errors and verification

400 means invalid request, 401 means a valid credential of the required role is
needed, 403 means the caller lacks pool or plot access, 404 means an unknown
resource or no active plots, 409 means a stale draft or missing emergency
approval, and 422 means incomplete daily inputs or policy.

Run `npm run test:aquaquota -w @dzagri/backend` after installing dependencies.
This builds the shared package and backend, then runs numerical, HTTP and
persistent-data lifecycle tests. The lifecycle verifies a new pool with new
users and plots, ownership, missing data, policy edits, stale publication,
concurrent HTTP retries, token rotation/revocation, audit and process restart.

## Sentinel-2 NDVI monitoring

The monitoring endpoints return JSON directly (not wrapped in a `data`
property). They prefer live Sentinel-2 L2A images only when
`NDVI_LIVE_ENABLED=true`, both CDSE credentials are configured, and the region
has a configured bounding box. The OAuth credentials are read only from
`CDSE_CLIENT_ID` and `CDSE_CLIENT_SECRET` on the backend; the frontend never
contacts Copernicus directly. Live images are cached under
`backend/public/ndvi/live/`. Copernicus availability, cloud filtering and
configured region coverage can limit live results; when live retrieval is
disabled or fails, matching prepared images are returned instead. No image
measurements or dates are invented.

Prepared PNGs in `backend/public/ndvi/` are exported Sentinel-2 L2A NDVI images
from Copernicus Browser. The backend scans their filenames at startup, and
serves them from `/ndvi/<file-name>`. Exact-filename entries in optional
`ndvi.meta.json` can supply `averageNDVI` and `cloudCoverPercent`; missing
metadata remains omitted. Live images use `/ndvi/live/<region>_<date>.png`.

The current Mostaganem bounding box is explicitly a placeholder around the
provided point and must be confirmed before operational use. Sétif, Biskra and
Tiaret have no configured bounding boxes yet, so live retrieval is skipped for
those regions until their rectangles are drawn in Copernicus Browser and added
to the backend configuration.

### `GET /api/monitoring/ndvi/regions`

Returns each prepared region and, when live mode is enabled, any cached live
image dates:

```json
[
  { "region": "Biskra", "dates": ["2026-11-08", "2026-12-08"] },
  { "region": "Sétif", "dates": ["2026-11-08", "2026-11-21"] }
]
```

### `GET /api/monitoring/ndvi?region=<region>&date=<YYYY-MM-DD>`

`region` is required and non-empty. `date` is optional; when omitted, the latest usable image is returned. Region
matching ignores case and accents (`Setif` matches `Sétif`). Success returns an
`NDVIResult`; unknown regions or dates return HTTP 200 with `NDVIUnavailable`.
`source` is `live` or `prepared`. A prepared result that replaces an attempted
live request can include a non-sensitive `fallbackReason` from `live_disabled`,
`no_credentials`, `auth_failed`, `no_image`, `timeout` or `error`.

```http
GET /api/monitoring/ndvi?region=Setif&date=2026-11-21
```

```json
{
  "region": "Sétif",
  "date": "2026-11-21",
  "imageUrl": "/ndvi/setif_2026-11-21.png",
  "source": "prepared",
  "satellite": "Sentinel-2 L2A"
}
```

`averageNDVI` and `cloudCoverPercent` are omitted unless available from
prepared metadata or a successful live statistics request. A cached live image
does not cause another upstream request and may omit `averageNDVI`.

### `GET /api/monitoring/ndvi/status`

Returns feature availability without disclosing credentials:

```json
{
  "liveEnabled": false,
  "credentialsConfigured": false,
  "regionsWithBbox": ["Mostaganem"]
}
```

`liveEnabled` is true only when the feature flag and both credentials are
configured. `regionsWithBbox` contains regions that currently have a bbox in
`backend/src/config/ndvi.regions.ts`.

### `POST /api/monitoring/ndvi/refresh`

Requests a live image for the latest catalog date matching the configured
region bbox and cloud filter, or for the requested date. The latest lookup uses
the preceding 365 days. Cached images are reused without a new image request.
The response is an `NDVIResult`, a prepared fallback with `fallbackReason`, or
`NDVIUnavailable` when neither source has a usable image.

```http
POST /api/monitoring/ndvi/refresh
Content-Type: application/json
```

```json
{ "region": "Mostaganem" }
```

Optional date:

```json
{ "region": "Mostaganem", "date": "2026-11-10" }
```

The request body is Zod-validated. `region` must be non-empty, and `date`, when
present, must be a real `YYYY-MM-DD` calendar date. Invalid requests return
HTTP 400 with a clear validation message. Rate limits, timeout and upstream
errors return a prepared fallback where available; raw provider errors and
credentials are never returned.

### `GET /api/monitoring/ndvi/compare?region=<region>&from=<date>&to=<date>`

All parameters are required. The response always orders `before` earlier than
`after`, regardless of query parameter order. `change` is included only when
both average NDVI values exist. If fewer than two dates exist for a known
region, the endpoint returns HTTP 200 with:

```json
{
  "status": "unavailable",
  "message": "Only one image is available for this region"
}
```

### Validation and unavailable responses

Dates in query parameters and the refresh body must use `YYYY-MM-DD` and
represent real calendar dates. Invalid values return HTTP 400 with a clear
error and field details, for example:

```json
{
  "error": "Invalid query parameters",
  "details": [
    { "field": "date", "message": "date must be a real calendar date" }
  ]
}
```

Unavailable images use HTTP 200 and the `NDVIUnavailable` shape:
`{ "status": "unavailable", "message": "..." }`. Unrecognized files and
unreadable prepared images are logged and excluded during startup scanning.
Live Process, Catalog and Statistics requests have a 15-second timeout and one
retry for server/network failures. Catalog results are cached for six hours
and live image requests are limited to 20 per hour. This integration depends
on Copernicus availability; if live data is unavailable, the fallback uses
prepared images.

The current CDSE documentation specifies the token URL listed in the request,
but the Sentinel Hub data endpoints use `/process/v1`, `/catalog/v1/search` and
`/statistics/v1` on `https://sh.dataspace.copernicus.eu` (not the proposed
`/api/v1/process`, `/api/v1/catalog/1.0.0/search` or `/api/v1/statistics`
paths). Catalog cloud filtering uses the documented CQL2 `eo:cloud_cover`
filter. Process requests use `input.bounds.bbox`, `sentinel-2-l2a` and
`input.data[].dataFilter.timeRange`; Statistics requests use the same bounds
and collection with `aggregation.timeRange`.

Run `npm run test:aquaquota -w @dzagri/backend` for NDVI loader, service and
HTTP regression tests along with the existing backend suite.


## Climate integration and demand generation

All routes below require a user bearer credential and enforce plot ownership or
assigned-manager access. Daily demand generation and stage-schedule edits require
a manager. Weather and scenario data retain their source, dates, plot location
and calculation assumptions.

Set coordinates using `PUT /api/climate/plots/:plotId/location`:

```json
{"latitude":34.85,"longitude":5.73}
```

Import weather with `POST /api/climate/plots/:plotId/weather/import`:

```json
{
  "periodStart":"2027-02-01",
  "periodEnd":"2027-08-01",
  "kind":"historical_analogue",
  "referenceStart":"2025-02-01"
}
```

Every weather/scenario period uses an inclusive start and exclusive end, with
1 to 366 days. This example maps the same number of historical days from the
chosen reference date onto the planning period. It is explicitly labeled
`historical_analogue`. The historical sequence retains day order, including
leap days; this is a sequence scenario rather than a multi-year climatology.

Supported kinds are `historical`, `forecast` and `historical_analogue`.
Historical and forecast imports use the actual requested dates. The adapter calls
Open-Meteo with daily mean temperature, precipitation sum and FAO reference ET,
using the Africa/Algiers timezone. Forecast availability is limited by the
provider. Requests outside its supported range return a clear 502 response.
Incomplete/null daily series are rejected atomically, and network requests time
out after 15 seconds. Import does not silently substitute another source.

The response returns `weatherId` and the complete stored series. Read it later
using `GET /api/climate/plots/:plotId/weather/:weatherId`.

For reviewed inputs from another source, use
`POST /api/climate/plots/:plotId/weather`:

```json
{
  "periodStart":"2026-12-11",
  "periodEnd":"2026-12-12",
  "source":"Reviewed weather observations",
  "days":[
    {"day":"2026-12-11","meanTemperatureC":19,"referenceEtMm":4,"precipitationMm":1}
  ]
}
```

The series must cover each requested day exactly once in chronological order.
Uploads are labeled `manual`. Changing plot coordinates invalidates previously
imported series for subsequent calculations.

### Calculate a seasonal scenario

`POST /api/climate/plots/:plotId/seasonal-estimates`:

```json
{
  "weatherId":"REPLACE_WITH_WEATHER_UUID",
  "effectiveRainFraction":0.5,
  "assumptions":"Illustrative conversion; review runoff and infiltration locally"
}
```

The effective-rain fraction is an explicit modeling assumption in [0,1]. Total
precipitation is multiplied by it. For each supported crop, daily gross demand
is calculated from its stage Kc, ET0, effective rain, stored plot area and
efficiency, then summed. The calculation uses the same demand formula as
AquaQuota. It omits carryover soil-water storage and humidity/wind adjustments.

The scenario uses the generic catalog stage schedules. Cultivar-specific
operational schedules can be reviewed separately on the active planting.
A weather period shorter than a crop's full modeled cycle excludes that crop's
water estimate with a reason. Days after one completed cycle have zero
irrigation demand under an explicit single-crop/fallow assumption.

The response includes `scenarioId`, climate summary, crop-specific gross
volumes, daily stage/demand breakdown, excluded crops, weather source and
assumptions. Supply is still supplied separately by the user/manager.

Reference it directly in `POST /api/crops/recommend`:

```json
{
  "plotId":"P01",
  "plantingDate":"2027-02-01",
  "assessmentEnd":"2027-08-01",
  "scenarioId":"REPLACE_WITH_SCENARIO_UUID"
}
```

Add optional `waterAvailability` for this exact plot and period to obtain
coverage. A scenario replaces explicit `climate` and `waterDemandEstimates`
fields in the request. The backend loads these server-side, validates plot and
period, and rejects a stale plot/location snapshot.

### Populate daily AquaQuota demand

First establish or activate a planting. Then import actual dated weather for
the desired operational days and call
`POST /api/climate/plots/:plotId/demand/generate` as the manager:

```json
{
  "weatherId":"REPLACE_WITH_WEATHER_UUID",
  "effectiveRainFraction":0.5,
  "assumptions":"Reviewed daily rainfall conversion",
  "overwrite":false
}
```

The generator determines the active crop stage for each day, stores daily Kc,
ET0 and effective rain, and records the weather/planting/schedule provenance.
The normal AquaQuota demand-summary and optimize endpoints then load these
inputs. Existing input rows require explicit `overwrite: true`. Each batch
commits atomically and increments the resource-pool revision.

Historical analogues are blocked for operational generation. Days before the
active planting or after its reviewed stage schedule are rejected. Extend or
review the schedule when the crop cycle differs from the generic profile.

### Provider sources and verification

The adapter parameters follow the provider's
[forecast API documentation](https://open-meteo.com/en/docs) and
[historical API documentation](https://open-meteo.com/en/docs/historical-weather-api).
Stored series preserve the source URL for attribution and reproducibility.

The integration tests exercise provider response parsing, null/missing data,
date remapping, network failure, daily generation, seasonal totals and ownership.
A live provider call from this workspace failed because outbound network access
is blocked. Live connectivity still needs verification in the deployment
environment.
