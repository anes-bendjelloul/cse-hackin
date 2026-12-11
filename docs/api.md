# API

The API listens on port `4000` by default. Crop and irrigation endpoints evaluate stored inputs. Farm and monitoring demonstration endpoints use mock data.

## `GET /api/health`

Returns `{ "status": "ok", "source": "mock" }`.

## `GET /api/farms`

Returns `{ "data": Farm[], "source": "mock" }`. The demo farm uses placeholder values.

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
| POST /api/crops/assessments/:assessmentId/select | Owner explicitly selects an eligible assessed crop |
| GET /api/crops/plots/:plotId/planting | Read selected crop, planting date and originating assessment |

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

Seasonal demand estimates are supplied inputs in this version. The service does
not extrapolate daily AquaQuota quotas or derive seasonal demand from a constant
crop coefficient. Delivery timing remains unassessed even when total volume is
covered.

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

Selection atomically records the crop and planting date, updates the plot's
cultivated crop ID, clears its previous daily irrigation inputs, increments the
pool revision and records an audit event. AquaQuota consequently requires fresh
daily coefficients and weather inputs, and older unpublished allocation drafts
become stale. Existing published assignments retain their historical values.

The selection takes effect on the plot immediately. This endpoint records one
current planting per plot; it does not schedule future crop rotations.
Repeating the same successful selection returns its receipt. Reusing the same
assessment for a different crop returns 409.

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

## Other prototype endpoints

`GET /api/monitoring/ndvi` returns mock monitoring values. General
farm endpoints retain their scaffold behavior. AquaQuota registered plots use
the pool-scoped routes documented above.
