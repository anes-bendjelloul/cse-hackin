# DZAgri

DZAgri is a starter monorepo for a sustainable agriculture platform. It contains a Next.js frontend, an Express REST API, and a shared TypeScript package. The irrigation API computes allocations from stored plot and daily demand inputs, with an optional synthetic demonstration. Other demo endpoints return mock data.

## Requirements

- Node.js 24 or newer (the irrigation backend uses built-in SQLite)
- npm 10 or newer

## Install

From the repository root:

```powershell
npm install
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env.local
```

Set MANAGER_API_TOKEN in the backend environment before starting AquaQuota. Other example environment values support local development.

## Start development

```powershell
npm run dev
```

This builds the shared types package, then starts the API at `http://localhost:4000` and the frontend at `http://localhost:3000`.

The applications can also be started independently:

```powershell
npm run dev -w @dzagri/backend
npm run dev -w @dzagri/frontend
```

In another terminal, copy each application's `.env.example` to `.env` (backend) or `.env.local` (frontend) if you have not already.

## Verify the API

```powershell
Invoke-RestMethod http://localhost:4000/api/health
```

Visit `http://localhost:3000` to see the landing page and API connection status. The dashboard routes are `/dashboard`, `/dashboard/crops`, `/dashboard/irrigation`, and `/dashboard/monitoring`.

## Build and run production output

```powershell
npm run build
npm run start
```

## API routes

See [docs/api.md](docs/api.md) for available endpoints, request bodies, and response formats.


## AquaQuota backend

AquaQuota stores resource pools, members, plots, dated demand inputs and policies
in SQLite. Managers calculate and publish reviewed allocations. Farmers can
manage their own plots and retrieve their assigned quotas. The API guide covers
credential provisioning, required inputs, versioned policies and history.

Set `MANAGER_API_TOKEN` before first startup. Use
`AQUAQUOTA_SEED_DEMO=true` for the report scenario or `false` for an empty
resource registry. Credentials and database files stay outside Git.

Run `npm run test:aquaquota -w @dzagri/backend` for the full AquaQuota suite.
The irrigation dashboard screens remain pending.

## Crop assessment backend

The crop API now assesses stored plot conditions and a proposed growing period
against three versioned profiles. Results include criterion explanations,
missing inputs and an optional seasonal water comparison. Plot owners explicitly
select a crop from an eligible assessment.

See [API documentation](docs/api.md) and [profile sources](docs/crop-profiles.md).
Run `npm run test:crops -w @dzagri/backend` to verify the workflow.
