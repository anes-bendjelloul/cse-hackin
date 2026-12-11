# DZAgri — Team Development Guide

**Project:** DZAgri – Smart Sustainable Agriculture Platform for Algeria  
**Hackathon duration:** 26 hours  
**Stack:** Next.js + React + TypeScript (frontend), Node.js + Express + TypeScript (backend)  
**Working model:** One GitHub monorepo, parallel module development, frequent integration.

---

## 1. Project overview

DZAgri is a web platform designed to help Algeria use agricultural land and water resources more efficiently. It combines geographic, climate, soil and satellite information to support agricultural decisions.

Its main goals are to:
1. Recommend crops suitable for selected regions or agricultural plots.
2. Estimate irrigation demand and distribute limited water across multiple plots.
3. Monitor vegetation conditions using satellite imagery and NDVI.
4. Present results through a dashboard and interactive map.

**Core message:** Choose the right crop, use water efficiently, and monitor the land.

### Problem and proposed workflow

Agricultural decisions depend on soil, climate, crop requirements, water availability and land condition. DZAgri brings these factors into one decision-support workflow. It is a prototype, not a replacement for agronomists or official water-allocation authorities.

1. The user selects a region or agricultural plot on the map.
2. The platform displays available plot information.
3. The crop module recommends suitable crops based on available inputs.
4. The user enters a water budget for one or more plots.
5. The irrigation module proposes an allocation within that budget.
6. The monitoring module displays satellite vegetation information and date comparisons.
7. The dashboard presents recommendations, allocations and monitoring results.

---

## 2. Scope and MVP

### Required for the demonstration

- Working web application with dashboard and navigation.
- Map showing a small number of selected Algerian demonstration areas or plots.
- Crop recommendations for a limited, researched set of crops and regions.
- Irrigation calculator or allocation optimizer for a small set of plots.
- At least one satellite-based NDVI visualization for a selected area, if data access permits.
- Simple comparison across dates if suitable imagery is available.
- Clear explanations of inputs, outputs and limitations.

### Optional only after the MVP works

- Authentication and farmer accounts.
- Coverage of every region in Algeria.
- More crops and detailed agronomic models.
- Advanced machine learning.
- Live analysis for arbitrary user-drawn fields.
- PDF reports and advanced administration.

**Scope rule:** A small, working and explainable demonstration is better than many incomplete features.

---

## 3. Technical architecture

```text
User
 |
 v
Next.js frontend (React + TypeScript)
 |
 | HTTP requests / JSON
 v
Node.js + Express backend (TypeScript)
 |
 +---- Crop recommendation service
 +---- Irrigation optimization service
 +---- Satellite / NDVI service
 +---- Farm data / storage
 |
 v
External data sources (when integrated)
```

### Frontend stack and responsibilities

- Next.js with App Router, React and TypeScript.
- Tailwind CSS for styling.
- Recharts for charts.
- React Leaflet / Leaflet for maps.
- Lucide React for icons.

The frontend owns the dashboard, navigation, forms, maps, charts, loading/error states and API calls. Keep API calls in a central `services/` area rather than scattering `fetch` calls throughout components.

### Backend stack and responsibilities

- Node.js, Express and TypeScript.
- REST API and JSON.
- Zod for request validation.
- dotenv for environment variables.
- CORS for frontend/backend communication.

The backend exposes endpoints, validates requests, calls business-logic services, returns consistent JSON and handles errors centrally.

### Data and storage

Initially, mock data or simple local data files are acceptable. A database is not required before the end-to-end workflow works. If a database is introduced, agree on its schema and setup instructions first.

### Architecture rules

- Routes define API paths.
- Controllers handle HTTP requests and responses.
- Services contain business logic.
- Components are reusable UI elements.
- Frontend services handle API communication.
- Shared types define common data contracts.
- Do not put all backend logic in route files or all frontend logic in page components.

---

## 4. Repository structure

Use one repository containing frontend, backend and shared types.

```text
dzagri/
├── frontend/
│   └── src/
│       ├── app/
│       │   ├── layout.tsx
│       │   ├── page.tsx
│       │   └── dashboard/
│       │       ├── page.tsx
│       │       ├── crops/
│       │       ├── irrigation/
│       │       └── monitoring/
│       ├── components/
│       │   ├── layout/
│       │   ├── dashboard/
│       │   ├── maps/
│       │   ├── charts/
│       │   └── common/
│       ├── services/
│       ├── hooks/
│       ├── types/
│       ├── lib/
│       └── styles/
├── backend/
│   └── src/
│       ├── config/
│       ├── routes/
│       ├── controllers/
│       ├── services/
│       ├── models/
│       ├── middleware/
│       ├── utils/
│       ├── types/
│       └── server.ts
├── shared/
│   └── types/
│       ├── farm.ts
│       ├── crop.ts
│       ├── irrigation.ts
│       └── monitoring.ts
├── docs/
│   └── API.md
├── .gitignore
├── README.md
└── package.json
```

The exact scaffold may differ slightly. Communicate structural changes to the team before everyone starts relying on particular paths.

---

## 5. Team roles and deliverables

Each module has one directly responsible owner. Owners must communicate input/output requirements early and help integrate their module.

### Member 1 — Project lead and frontend

**Responsibilities**
- Confirm the MVP and keep the team focused.
- Maintain the task board and monitor progress.
- Build the application layout, sidebar/navigation and dashboard.
- Build the map view and reusable UI components.
- Connect frontend pages to backend endpoints.
- Coordinate integration and final demo preparation.

**Deliverables:** Responsive dashboard, navigation, map and module pages connected to the backend, and the final integrated user journey.

### Member 2 — Backend and integration

**Responsibilities**
- Set up the Express server and configuration.
- Implement API routes, controllers and services.
- Define and document request/response formats.
- Validate incoming data and handle errors.
- Provide mock responses early so frontend development can proceed.
- Integrate outputs from the other module owners.

**Deliverables:** Running backend, agreed API endpoints, `docs/API.md` and consistent success/error responses.

### Member 3 — Crop recommendation

**Responsibilities**
- Select a manageable set of demonstration regions and crops with the team.
- Research crop requirements.
- Identify relevant inputs such as soil type, climate and water availability.
- Define a transparent scoring or rule-based method.
- Return recommendations with scores and explanations.
- Document assumptions and data sources.

**Deliverables:** Crop/region data, recommendation function/service, example input/output cases and an explanation of criteria and limitations.

### Member 4 — Satellite monitoring and GIS

**Responsibilities**
- Investigate Sentinel-2 imagery for selected demonstration areas.
- Identify usable imagery dates and check cloud conditions.
- Calculate or retrieve NDVI using red and near-infrared bands.
- Prepare a map layer, image or statistics for the frontend.
- Compare dates when suitable imagery is available.
- Explain what NDVI can and cannot tell us.

**Deliverables:** At least one usable NDVI visualization if data access permits, values/statistics with location and date, a frontend-ready output format, and source/interpretation notes.

### Member 5 — Irrigation and water optimization

**Responsibilities**
- Identify water-demand inputs for the selected crops.
- Define a small scenario with multiple plots.
- Agree on defensible priority criteria with the crop module owner.
- Implement a transparent allocation algorithm.
- Test sufficient-water and insufficient-water scenarios.
- Return requested and allocated water for each plot.

**Deliverables:** Water-demand assumptions and sources, allocation function/service, example scenarios and test results, and an explanation of the optimization objective and limitations.

### Dependencies

- Crop recommendation and irrigation must use compatible crop names and crop data.
- Backend must agree on API contracts with all module owners before integration.
- Satellite monitoring must provide a known output format, including location and date.
- Frontend should use mock responses first, then replace them with real backend responses.
- The project lead coordinates shared decisions and prevents incompatible formats.

---

## 6. Shared data contracts

Agree on field names and types before parallel development. Shared TypeScript definitions should be the source of truth.

### Farm

```ts
export interface Farm {
  id: number;
  name: string;
  region: string;
  latitude: number;
  longitude: number;
  areaHectares: number;
  soilType: string;
  crop?: string;
  availableWaterM3: number;
}
```

Example farm:

```json
{
  "id": 1,
  "name": "Farm A",
  "region": "Biskra",
  "latitude": 34.85,
  "longitude": 5.73,
  "areaHectares": 5,
  "soilType": "sandy",
  "crop": "tomato",
  "availableWaterM3": 1200
}
```

### Crop recommendation

```ts
export interface CropRecommendation {
  crop: string;
  suitabilityScore: number;
  reasons: string[];
}
```

The score is a prototype score based on defined criteria. Do not present it as a scientifically validated probability.

### Irrigation allocation

```ts
export interface IrrigationAllocation {
  farmId: number;
  crop: string;
  requestedWaterM3: number;
  allocatedWaterM3: number;
  priority: number;
}
```

### NDVI result

```ts
export interface NDVIResult {
  region: string;
  date: string;
  averageNDVI: number;
  imageUrl?: string;
}
```

Use ISO date strings such as `2026-12-10`. Do not invent real NDVI values or imagery. Clearly label mock values used during UI development.

---

## 7. API contract

The backend owner should create these endpoints early, initially returning mock data if necessary.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | Check backend status |
| GET | `/api/farms` | Retrieve demonstration farms |
| POST | `/api/crops/recommend` | Request crop recommendations |
| POST | `/api/irrigation/optimize` | Request water allocation |
| GET | `/api/monitoring/ndvi` | Retrieve NDVI monitoring data |

### Crop request example

`POST /api/crops/recommend`

```json
{
  "region": "Biskra",
  "soilType": "sandy",
  "areaHectares": 5
}
```

Illustrative response:

```json
{
  "recommendations": [
    {
      "crop": "Tomato",
      "suitabilityScore": 87,
      "reasons": ["Example reason based on the selected criteria"]
    }
  ]
}
```

These values are mock examples, not validated agricultural conclusions.

### Irrigation request example

`POST /api/irrigation/optimize`

```json
{
  "availableWaterM3": 1200,
  "farms": [
    {
      "farmId": 1,
      "crop": "wheat",
      "requestedWaterM3": 500,
      "priority": 1
    },
    {
      "farmId": 2,
      "crop": "tomato",
      "requestedWaterM3": 800,
      "priority": 2
    }
  ]
}
```

The response should return an allocation for each farm and ensure the total allocation does not exceed the available budget.

### NDVI request example

`GET /api/monitoring/ndvi?region=Biskra`

The response should identify the region, observation date, average NDVI and image URL if available. If imagery is unavailable, return a clear status/message rather than fabricated satellite results.

### Document every endpoint

Record its method/path, required inputs and types, example request/response, possible validation errors, and whether the response contains real or mock data.

---

## 8. Module implementation notes

### 8.1 Crop suitability

Start with a small set of crops and regions. Use researched crop requirements and clearly stated rules. Potential inputs include:
- Soil type and relevant soil properties, if available.
- Regional climate and temperature.
- Rainfall or water availability.
- Crop water requirements.
- Growing season.

Do not claim a crop is suitable based on region name alone. If detailed soil or climate data is unavailable, state assumptions and limit the recommendation accordingly. Explain *why* each crop was suggested, not only its score.

### 8.2 Irrigation optimization

Keep two concepts separate:

- **Irrigation demand:** an estimate of how much water a crop/plot needs.
- **Water allocation:** how to distribute a limited total supply across several plots.

A possible simple model:

- `D_i`: estimated water demand for plot i.
- `W_i`: water allocated to plot i.
- `B`: total available water.
- `P_i`: agreed priority weight for plot i.

Illustrative objective:

\[
\max \sum_i P_i \times \min(W_i,D_i)
\]

Subject to:

\[
\sum_i W_i \leq B,\qquad 0 \leq W_i \leq D_i
\]

This is one possible model, not a validated agronomic policy. Priority weights need explicit justification, for example crop growth stage or sensitivity to water deficit. Do not claim that the result maximizes yield unless a validated yield-response model supports that claim.

For the MVP, a transparent rule-based method or a small linear optimization model is sufficient.

Test:
- Available water greater than total demand.
- Available water equal to total demand.
- Available water lower than total demand.
- A plot with zero demand.
- Invalid or negative inputs.

### 8.3 Satellite monitoring and NDVI

NDVI is calculated as:

\[
NDVI = \frac{NIR - Red}{NIR + Red}
\]

For Sentinel-2:
- B08 is the near-infrared band.
- B04 is the red band.

NDVI indicates vegetation greenness/activity. It is **not** a direct measurement of soil fertility, crop yield or exact irrigation need.

Practical issues:
- Cloud and shadow contamination.
- Choosing comparable observation dates.
- Correctly identifying the selected field/area.
- Explaining spatial resolution and limitations.
- Avoiding conclusions from one image alone.

Useful resources:
- [Copernicus Browser](https://browser.dataspace.copernicus.eu/)
- [Copernicus Data Space Ecosystem](https://dataspace.copernicus.eu/)
- [Sentinel Hub API introduction](https://documentation.dataspace.copernicus.eu/notebook-samples/sentinelhub/getting_started/introduction_to_SH_APIs.html)
- [Sentinel Hub Process API](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Process.html)

**MVP fallback:** If API access or processing takes too long, use a prepared, properly attributed satellite image or precomputed result for a selected area. Clearly label its location, date and source. Do not present sample values as live data.

---

## 9. GitHub collaboration rules

### Branch workflow

- `main` contains the stable, integrated version.
- Each developer works on a feature branch.
- Open a Pull Request (PR) to merge work into `main`.
- Review and test changes before merging.
- Pull the latest agreed changes regularly.

Suggested branches:

```text
main
frontend
backend
crop-recommendation
satellite-monitoring
irrigation-optimization
```

For smaller tasks, create branches from the relevant module branch, such as `frontend/dashboard-layout`.

### Common commands

```bash
# Clone the repository
git clone https://github.com/USERNAME/DZAgri.git
cd DZAgri

# Create and switch to your branch
git checkout -b frontend

# Check changed files
git status

# Stage and commit
git add .
git commit -m "Build dashboard layout"

# Push your branch
git push -u origin frontend

# Get the latest changes
git pull
```

Replace `frontend` with your assigned branch name.

### Team rules

1. Never commit `.env`, API keys, passwords or secrets.
2. Keep `.env.example` updated with variable names but no secret values.
3. Do not commit `node_modules`.
4. Do not overwrite another person's work without discussing it.
5. Keep commits small and use descriptive messages.
6. Communicate shared type or API changes before making them.
7. Do not merge untested code into `main`.
8. Tell the team early when blocked.

### GitHub Project board

Use these columns:
- **To Do**
- **In Progress**
- **Review**
- **Done**

Every task needs one owner, a clear deliverable, a checkpoint/deadline and acceptance criteria.

---

## 10. General 26-hour plan

This is a time-boxed plan, not a reason to delay integration until the end. Connect small pieces continuously.

| Time | Phase | Main activities |
|---|---|---|
| Hours 0–2 | Kickoff and scope | Agree on problem, MVP, demonstration regions/crops, roles, repository and task board |
| Hours 2–4 | Design and contracts | Confirm UI flow, architecture, shared types, API contracts, crop criteria, water model and satellite-data feasibility |
| Hours 4–11 | Parallel implementation | Build frontend, backend and three domain modules; use mock data where needed |
| Hours 11–16 | Integration | Connect frontend/backend and crop, irrigation and NDVI outputs; resolve format mismatches |
| Hours 16–21 | Testing and refinement | Test calculations, constraints, data display, map, dates, errors and complete user journey |
| Hours 21–26 | Demo preparation | Fix critical bugs, prepare backup screenshots/data, rehearse pitch and demo, document limitations |

### Integration checkpoints

- **By hour 2:** repository, owners and project scope agreed.
- **By hour 4:** frontend/backend run locally; API contract and shared types agreed.
- **By hour 7:** frontend displays backend mock data; each module has a basic function or a clearly identified blocker.
- **By hour 11:** first versions of all modules are available for integration.
- **By hour 16:** one end-to-end workflow works.
- **By hour 21:** core demo is tested and stable.
- **By hour 26:** presentation and fallback demo materials are ready.

Reserve meaningful time for integration and testing. A feature that works only on its developer's machine is not complete.

---

## 11. Project management methodology

We will use a lightweight **Agile approach inspired by Scrum**, combined with **prototyping**.

- Divide the project into small tasks with clear owners.
- Use a shared task board.
- Check progress briefly every 2–3 hours.
- Build an early prototype and improve it through testing.
- Integrate continuously.
- Reprioritize when a task becomes blocked or too expensive.

This is a lightweight hackathon adaptation, not a full Scrum process.

### Short team check-ins

Each member answers:
1. What have I completed?
2. What am I working on next?
3. Am I blocked by anything?
4. Do I need an input or decision from someone else?

The project lead removes blockers, clarifies priorities and protects time for integration.

---

## 12. Testing and acceptance criteria

A module is not complete merely because code exists. It must produce a result another team member can use.

### Frontend
- Main pages load.
- Navigation works.
- Layout is usable on the demonstration device.
- Loading, empty and error states are handled.
- API data is displayed correctly.

### Backend
- Server starts using documented commands.
- `/api/health` returns success.
- Each endpoint validates inputs.
- Errors return useful status codes and messages.
- Response formats match the shared contract.

### Crop module
- Handles supported regions and crops.
- Returns recommendations and reasons.
- Handles missing/invalid inputs.
- Documents criteria and assumptions.

### Irrigation module
- Total allocation never exceeds available water.
- No allocation is negative.
- Allocation does not exceed modeled demand for a plot.
- Sufficient-water and insufficient-water scenarios are tested.
- Priority logic is explained.

### Satellite module
- Result identifies location and observation date.
- NDVI/image source is recorded.
- Cloud/imagery limitations are stated.
- Mock or prepared imagery is clearly labelled if not live.

### End-to-end demonstration

The team should be able to complete this sequence without manually editing code:
1. Open the DZAgri dashboard.
2. Select a demonstration region or plot.
3. View crop recommendations.
4. Enter a limited water budget and view allocations.
5. Open vegetation monitoring and view the available NDVI result.
6. Explain where the data came from and what the result means.

---

## 13. Suggested final demo and pitch

### Demo sequence

1. Introduce the agricultural resource-efficiency problem.
2. Select a demonstration region on the map.
3. Show crop recommendations and explain the criteria.
4. Enter a limited water budget and show how the platform distributes water across plots.
5. Show satellite vegetation monitoring and compare dates if available.
6. Summarize how the modules support more informed agricultural decisions.

**Key message:** DZAgri brings crop suitability, water allocation and satellite vegetation monitoring together to support more sustainable agricultural decisions in Algeria.

Be transparent about:
- Real satellite observations versus prepared/mock examples.
- Measured data versus estimated values.
- Prototype suitability scores versus validated agronomic recommendations.
- Model-based water allocation versus an official irrigation decision.

A credible prototype with honest limitations is stronger than unsupported claims.

---

## 14. First team meeting checklist

- [ ] Everyone understands the problem and DZAgri workflow.
- [ ] MVP and optional features are agreed.
- [ ] Demonstration regions and crops are selected.
- [ ] Each module has one owner.
- [ ] GitHub repository access works for everyone.
- [ ] Each developer can run the project locally.
- [ ] Shared TypeScript types are agreed.
- [ ] API endpoints and request/response formats are agreed.
- [ ] Crop suitability criteria are documented.
- [ ] Irrigation objective, constraints and priority criteria are documented.
- [ ] Satellite imagery feasibility has been checked for selected areas.
- [ ] GitHub task board and first checkpoints are created.

---

## 15. Final reminders

- Build the smallest complete version first.
- Use mock data to unblock UI and API development, but label it clearly.
- Do not invent agricultural facts, satellite observations or scientific accuracy.
- Keep module interfaces stable and communicate changes.
- Integrate early and often.
- Ask for help as soon as you are blocked.
- Protect the final hours for testing, demo preparation and presentation.

**Our priority is not to build the biggest platform in 26 hours. It is to deliver one coherent, working and explainable DZAgri prototype.**
