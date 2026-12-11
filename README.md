# DZAgri

DZAgri is a starter monorepo for a sustainable agriculture platform. It contains a Next.js frontend, an Express REST API, and a shared TypeScript package. The irrigation API computes draft allocations from synthetic plots. Other demo endpoints return mock data.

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

The example environment values work for local development and can be kept as-is.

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
