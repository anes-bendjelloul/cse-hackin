import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import express from "express";
import { test } from "node:test";

const { loadNDVIResults } = await import("../dist/data/ndvi.loader.js");
const {
  createMonitoringService,
} = await import("../dist/services/monitoringService.js");
const {
  createMonitoringController,
} = await import("../dist/controllers/monitoringController.js");
const { createMonitoringRoutes } = await import("../dist/routes/monitoringRoutes.js");
const { errorHandler } = await import("../dist/middleware/errorHandler.js");
const {
  CdseAuthError,
  CdseNoImageError,
  CdseRequestError,
  CdseTimeoutError,
  fetchAverageNdvi,
  fetchNdviPng,
  getToken,
  resetCdseServiceCaches,
} = await import("../dist/services/cdse.service.js");
const { resetMonitoringLiveGuardsForTests } = await import(
  "../dist/services/monitoringService.js"
);

function preparedImage(region, date, averageNDVI, cloudCoverPercent) {
  return {
    region,
    date,
    ...(averageNDVI === undefined ? {} : { averageNDVI }),
    ...(cloudCoverPercent === undefined ? {} : { cloudCoverPercent }),
    imageUrl: `/ndvi/${region.toLowerCase()}_${date}.png`,
    source: "prepared",
    satellite: "Sentinel-2 L2A",
  };
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])));
  return Buffer.concat([length, typeBytes, data, checksum]);
}

function rgbaPng({ transparent = false } = {}) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  header[9] = 6;
  const scanline = Buffer.from(transparent ? [0, 0, 0, 0, 0] : [0, 47, 74, 43, 255]);
  return Buffer.concat([
    signature,
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(scanline)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function imageResponse(image, status = 200) {
  return new Response(image, {
    status,
    headers: { "content-type": "image/png" },
  });
}

function liveOptions(directory, cdse, extra = {}) {
  return {
    directory,
    liveEnabled: () => true,
    credentialsConfigured: () => true,
    cdse: {
      fetchNdviPng: async () => rgbaPng(),
      listAvailableDates: async () => [],
      fetchAverageNdvi: async () => undefined,
      ...cdse,
    },
    ...extra,
  };
}

function preparedOnlyOptions() {
  return {
    liveEnabled: () => false,
    credentialsConfigured: () => false,
  };
}

async function withTestCredentials(callback) {
  const previousId = process.env.CDSE_CLIENT_ID;
  const previousSecret = process.env.CDSE_CLIENT_SECRET;
  process.env.CDSE_CLIENT_ID = "test-client-id";
  process.env.CDSE_CLIENT_SECRET = "test-client-secret";
  try {
    await callback();
  } finally {
    if (previousId === undefined) delete process.env.CDSE_CLIENT_ID;
    else process.env.CDSE_CLIENT_ID = previousId;
    if (previousSecret === undefined) delete process.env.CDSE_CLIENT_SECRET;
    else process.env.CDSE_CLIENT_SECRET = previousSecret;
    resetCdseServiceCaches();
  }
}

test("NDVI loader parses filenames, validates dates, and merges exact-name metadata", () => {
  const directory = mkdtempSync(join(tmpdir(), "dzagri-ndvi-"));
  const warnings = [];
  try {
    writeFileSync(join(directory, "setif_2026-02-28.png"), "image");
    writeFileSync(join(directory, "setif_2026-13-45.png"), "bad date");
    writeFileSync(join(directory, "unrelated.txt"), "ignore");
    writeFileSync(
      join(directory, "ndvi.meta.json"),
      JSON.stringify({
        "setif_2026-02-28.png": {
          cloudCoverPercent: 8,
          averageNDVI: 0.52,
        },
      }),
    );

    const results = loadNDVIResults(directory, (message) => warnings.push(message));
    assert.equal(results.length, 1);
    assert.deepEqual(results[0], {
      region: "Sétif",
      date: "2026-02-28",
      averageNDVI: 0.52,
      imageUrl: "/ndvi/setif_2026-02-28.png",
      source: "prepared",
      satellite: "Sentinel-2 L2A",
      cloudCoverPercent: 8,
    });
    assert.ok(warnings.some((message) => message.includes("real YYYY-MM-DD")));
    assert.ok(warnings.some((message) => message.includes("unrelated.txt")));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("NDVI loader leaves optional measurements omitted when metadata is missing", () => {
  const directory = mkdtempSync(join(tmpdir(), "dzagri-ndvi-"));
  try {
    writeFileSync(join(directory, "mostaganem_2026-11-10.png"), "image");
    const [result] = loadNDVIResults(directory, () => {});
    assert.equal(result.region, "Mostaganem");
    assert.equal(result.imageUrl, "/ndvi/mostaganem_2026-11-10.png");
    assert.equal("averageNDVI" in result, false);
    assert.equal("cloudCoverPercent" in result, false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("NDVI service matches regions accent-insensitively and defaults to latest date", async () => {
  const service = createMonitoringService([
    preparedImage("Sétif", "2026-11-08"),
    preparedImage("Sétif", "2026-11-21"),
  ], preparedOnlyOptions());
  assert.deepEqual(service.listRegions(), [
    { region: "Sétif", dates: ["2026-11-08", "2026-11-21"] },
  ]);
  assert.equal((await service.getNDVI("Setif")).date, "2026-11-21");
  assert.equal((await service.getNDVI("sétif", "2026-11-08")).date, "2026-11-08");
  assert.deepEqual(await service.getNDVI("unknown"), {
    status: "unavailable",
    message: "No prepared NDVI images are available for unknown.",
  });
});

test("NDVI service orders compare dates and only calculates change with both averages", async () => {
  const withAverages = createMonitoringService([
    preparedImage("Biskra", "2026-12-08", 0.68),
    preparedImage("Biskra", "2026-11-08", 0.41),
  ], preparedOnlyOptions());
  assert.deepEqual(
    await withAverages.compareNDVI("Biskra", "2026-12-08", "2026-11-08"),
    {
      region: "Biskra",
      before: {
        ...preparedImage("Biskra", "2026-11-08", 0.41),
        fallbackReason: "live_disabled",
      },
      after: {
        ...preparedImage("Biskra", "2026-12-08", 0.68),
        fallbackReason: "live_disabled",
      },
      change: 0.68 - 0.41,
    },
  );

  const withoutAverages = createMonitoringService([
    preparedImage("Tiaret", "2026-11-02"),
    preparedImage("Tiaret", "2026-12-07"),
  ], preparedOnlyOptions());
  const comparison = await withoutAverages.compareNDVI(
    "Tiaret",
    "2026-11-02",
    "2026-12-07",
  );
  assert.equal("status" in comparison, false);
  assert.equal("change" in comparison, false);
});

test("monitoring API validates query dates and returns unavailable for a single-date region", async () => {
  const service = createMonitoringService([
    preparedImage("Biskra", "2026-11-08", 0.41),
    preparedImage("Biskra", "2026-12-08", 0.68),
    preparedImage("Tiaret", "2026-12-07"),
    preparedImage("Mostaganem", "2026-11-10"),
    preparedImage("Mostaganem", "2026-12-07"),
  ], preparedOnlyOptions());
  const app = express();
  app.use(express.json());
  app.use(
    "/api/monitoring",
    createMonitoringRoutes(createMonitoringController(service)),
  );
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/api/monitoring`;

  try {
    const invalidRegionsQuery = await fetch(`${base}/ndvi/regions?unexpected=1`);
    assert.equal(invalidRegionsQuery.status, 400);

    const invalid = await fetch(`${base}/ndvi?region=Biskra&date=2026-13-45`);
    assert.equal(invalid.status, 400);
    assert.match((await invalid.json()).details[0].message, /real calendar date/);

    const invalidRefresh = await fetch(`${base}/ndvi/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ region: "Biskra", date: "2026-13-45" }),
    });
    assert.equal(invalidRefresh.status, 400);

    const preparedRefresh = await fetch(`${base}/ndvi/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ region: "Biskra" }),
    });
    assert.equal(preparedRefresh.status, 200);
    const refreshResult = await preparedRefresh.json();
    assert.equal(refreshResult.source, "prepared");
    assert.equal(refreshResult.fallbackReason, "live_disabled");

    const status = await fetch(`${base}/ndvi/status`);
    assert.equal(status.status, 200);
    assert.deepEqual(await status.json(), {
      liveEnabled: false,
      credentialsConfigured: false,
      regionsWithBbox: ["Mostaganem"],
    });

    const compareWithValues = await fetch(
      `${base}/ndvi/compare?region=Biskra&from=2026-11-08&to=2026-12-08`,
    );
    assert.equal(compareWithValues.status, 200);
    assert.ok(
      Math.abs((await compareWithValues.json()).change - 0.27) < 1e-12,
    );

    const compareMissingMetadata = await fetch(
      `${base}/ndvi/compare?region=Mostaganem&from=2026-11-10&to=2026-12-07`,
    );
    assert.equal(compareMissingMetadata.status, 200);
    const comparison = await compareMissingMetadata.json();
    assert.equal(comparison.before.date, "2026-11-10");
    assert.equal(comparison.after.date, "2026-12-07");
    assert.equal("change" in comparison, false);

    const compareSingleImage = await fetch(
      `${base}/ndvi/compare?region=Tiaret&from=2026-11-02&to=2026-12-07`,
    );
    assert.equal(compareSingleImage.status, 200);
    assert.deepEqual(await compareSingleImage.json(), {
      status: "unavailable",
      message: "Only one image is available for this region",
    });
  } finally {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
  }
});

test("CDSE OAuth token is cached and refreshed before expiry", async () => {
  await withTestCredentials(async () => {
    resetCdseServiceCaches();
    let tokenRequests = 0;
    const fetcher = async () => {
      tokenRequests += 1;
      return jsonResponse({
        access_token: `token-${tokenRequests}`,
        expires_in: 3600,
      });
    };

    assert.equal(await getToken(fetcher, 1000), "token-1");
    assert.equal(await getToken(fetcher, 2000), "token-1");
    assert.equal(await getToken(fetcher, 4_000_000), "token-2");
    assert.equal(tokenRequests, 2);
  });
});

test("CDSE retries a 5xx once and validates the Sentinel Hub request", async () => {
  await withTestCredentials(async () => {
    resetCdseServiceCaches();
    let imageRequests = 0;
    let tokenRequests = 0;
    const fetcher = async (url, init) => {
      if (url.endsWith("/token")) {
        tokenRequests += 1;
        return jsonResponse({ access_token: "mock-token", expires_in: 3600 });
      }
      assert.equal(url, "https://sh.dataspace.copernicus.eu/process/v1");
      imageRequests += 1;
      const body = JSON.parse(init.body);
      assert.equal(body.input.data[0].type, "sentinel-2-l2a");
      assert.equal(body.input.data[0].dataFilter.maxCloudCoverage, 30);
      assert.equal(body.input.data[0].dataFilter.timeRange.from, "2026-11-10T00:00:00Z");
      assert.deepEqual(body.input.bounds.bbox, [0.235, 35.935, 0.245, 35.945]);
      return imageRequests === 1
        ? new Response("", { status: 503 })
        : imageResponse(rgbaPng());
    };

    const image = await fetchNdviPng(
      [0.235, 35.935, 0.245, 35.945],
      "2026-11-10",
      fetcher,
      100,
    );
    assert.equal(image.length > 0, true);
    assert.equal(imageRequests, 2);
    assert.equal(tokenRequests, 1);
  });
});

test("CDSE rejects fully transparent images and classifies auth failures", async () => {
  await withTestCredentials(async () => {
    resetCdseServiceCaches();
    const transparentFetcher = async (url) =>
      url.endsWith("/token")
        ? jsonResponse({ access_token: "mock-token", expires_in: 3600 })
        : imageResponse(rgbaPng({ transparent: true }));
    await assert.rejects(
      fetchNdviPng(
        [0.235, 35.935, 0.245, 35.945],
        "2026-11-10",
        transparentFetcher,
        100,
      ),
      CdseNoImageError,
    );

    resetCdseServiceCaches();
    const unauthorizedFetcher = async (url) =>
      url.endsWith("/token")
        ? jsonResponse({ access_token: "mock-token", expires_in: 3600 })
        : new Response("", { status: 401 });
    await assert.rejects(
      fetchNdviPng(
        [0.235, 35.935, 0.245, 35.945],
        "2026-11-10",
        unauthorizedFetcher,
        100,
      ),
      CdseAuthError,
    );
  });
});

test("CDSE timeout is typed after the request deadline", async () => {
  await withTestCredentials(async () => {
    resetCdseServiceCaches();
    let imageRequests = 0;
    const fetcher = async (url, init) => {
      if (url.endsWith("/token")) {
        return jsonResponse({ access_token: "mock-token", expires_in: 3600 });
      }
      imageRequests += 1;
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(new Error("aborted")));
      });
    };
    await assert.rejects(
      fetchNdviPng(
        [0.235, 35.935, 0.245, 35.945],
        "2026-11-10",
        fetcher,
        5,
      ),
      CdseTimeoutError,
    );
    assert.equal(imageRequests, 2);
  });
});

test("Catalog dates are filtered and cached for six hours", async () => {
  await withTestCredentials(async () => {
    resetCdseServiceCaches();
    let catalogRequests = 0;
    const fetcher = async (url, init) => {
      if (url.endsWith("/token")) {
        return jsonResponse({ access_token: "mock-token", expires_in: 3600 });
      }
      assert.equal(url, "https://sh.dataspace.copernicus.eu/catalog/v1/search");
      assert.equal(init.headers.Accept, "application/geo+json");
      const body = JSON.parse(init.body);
      assert.deepEqual(body.collections, ["sentinel-2-l2a"]);
      assert.equal(body.filter, "eo:cloud_cover <= 30");
      assert.equal("filter-lang" in body, false);
      catalogRequests += 1;
      if (catalogRequests === 1) {
        assert.equal("next" in body, false);
        return jsonResponse({
          features: [{ properties: { datetime: "2026-11-08T10:00:00Z" } }],
          context: { next: 100 },
        });
      }
      assert.equal(body.next, 100);
      return jsonResponse({
        features: [{ properties: { datetime: "2026-11-10T10:00:00Z" } }],
      });
    };
    const { listAvailableDates } = await import(
      "../dist/services/cdse.service.js"
    );
    const bbox = [0.235, 35.935, 0.245, 35.945];
    assert.deepEqual(
      await listAvailableDates(bbox, "2026-11-01", "2026-11-30", fetcher, 1000, 100),
      ["2026-11-08", "2026-11-10"],
    );
    assert.deepEqual(
      await listAvailableDates(bbox, "2026-11-01", "2026-11-30", fetcher, 2000, 100),
      ["2026-11-08", "2026-11-10"],
    );
    assert.equal(catalogRequests, 2);
  });
});

test("Statistics response supplies a real NDVI mean when available", async () => {
  await withTestCredentials(async () => {
    resetCdseServiceCaches();
    const fetcher = async (url) =>
      url.endsWith("/token")
        ? jsonResponse({ access_token: "mock-token", expires_in: 3600 })
        : jsonResponse({
            data: [
              {
                outputs: {
                  ndvi: { bands: { B0: { stats: { mean: 0.42 } } } },
                },
              },
            ],
          });
    assert.equal(
      await fetchAverageNdvi(
        [0.235, 35.935, 0.245, 35.945],
        "2026-11-10",
        fetcher,
        100,
      ),
      0.42,
    );
  });
});

test("disabled live mode and missing credentials return prepared data without network calls", async () => {
  const directory = mkdtempSync(join(tmpdir(), "dzagri-ndvi-"));
  try {
    let requests = 0;
    const cdse = {
      fetchNdviPng: async () => {
        requests += 1;
        return rgbaPng();
      },
      listAvailableDates: async () => {
        requests += 1;
        return [];
      },
      fetchAverageNdvi: async () => {
        requests += 1;
        return undefined;
      },
    };
    const prepared = [preparedImage("Mostaganem", "2026-11-10")];
    const disabled = createMonitoringService(prepared, {
      ...liveOptions(directory, cdse),
      liveEnabled: () => false,
    });
    assert.equal(
      (await disabled.getNDVI("Mostaganem", "2026-11-10")).fallbackReason,
      "live_disabled",
    );

    const missingCredentials = createMonitoringService(prepared, {
      ...liveOptions(directory, cdse),
      credentialsConfigured: () => false,
    });
    assert.equal(
      (await missingCredentials.getNDVI("Mostaganem", "2026-11-10"))
        .fallbackReason,
      "no_credentials",
    );
    assert.equal(requests, 0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("401, no-image and timeout errors fall back with sanitized reasons", async () => {
  const directory = mkdtempSync(join(tmpdir(), "dzagri-ndvi-"));
  const warnings = [];
  try {
    const prepared = [preparedImage("Mostaganem", "2026-11-10")];
    const cases = [
      [new CdseAuthError("private credential details"), "auth_failed"],
      [new CdseNoImageError(), "no_image"],
      [new CdseTimeoutError(), "timeout"],
    ];
    for (const [failure, reason] of cases) {
      resetMonitoringLiveGuardsForTests();
      const service = createMonitoringService(
        prepared,
        liveOptions(
          directory,
          {
            fetchNdviPng: async () => {
              throw failure;
            },
          },
          { warn: (message) => warnings.push(message) },
        ),
      );
      const result = await service.getNDVI("Mostaganem", "2026-11-10");
      assert.equal(result.source, "prepared");
      assert.equal(result.fallbackReason, reason);
    }
    assert.equal(warnings.join("\n").includes("private credential details"), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("catalog failures log a safe phase and HTTP status, then use prepared data", async () => {
  const directory = mkdtempSync(join(tmpdir(), "dzagri-ndvi-"));
  const warnings = [];
  try {
    const service = createMonitoringService(
      [preparedImage("Mostaganem", "2026-12-07")],
      liveOptions(
        directory,
        {
          listAvailableDates: async () => {
            throw new CdseRequestError("provider response must stay private", 400);
          },
        },
        { warn: (message) => warnings.push(message) },
      ),
    );
    const result = await service.refreshNDVI("Mostaganem");
    assert.equal(result.source, "prepared");
    assert.equal(result.fallbackReason, "error");
    assert.match(warnings[0], /during catalog: error HTTP 400/);
    assert.equal(warnings.join("\n").includes("provider response must stay private"), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("regions without a bbox stay on prepared data", async () => {
  const directory = mkdtempSync(join(tmpdir(), "dzagri-ndvi-"));
  try {
    let requests = 0;
    const service = createMonitoringService(
      [preparedImage("Sétif", "2026-11-21")],
      liveOptions(directory, {
        fetchNdviPng: async () => {
          requests += 1;
          return rgbaPng();
        },
      }),
    );
    const result = await service.getNDVI("Setif", "2026-11-21");
    assert.equal(result.source, "prepared");
    assert.equal("fallbackReason" in result, false);
    assert.equal(requests, 0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("live cache hits avoid network calls and are listed with prepared dates", async () => {
  const directory = mkdtempSync(join(tmpdir(), "dzagri-ndvi-"));
  try {
    mkdirSync(join(directory, "live"));
    writeFileSync(
      join(directory, "live", "mostaganem_2026-11-10.png"),
      rgbaPng(),
    );
    let requests = 0;
    let statisticsRequests = 0;
    const service = createMonitoringService(
      [
        preparedImage("Mostaganem", "2026-11-08"),
        preparedImage("Mostaganem", "2026-11-10"),
      ],
      liveOptions(directory, {
        fetchNdviPng: async () => {
          requests += 1;
          return rgbaPng();
        },
        fetchAverageNdvi: async () => {
          statisticsRequests += 1;
          return 0.42;
        },
      }),
    );
    const result = await service.getNDVI("Mostaganem", "2026-11-10");
    assert.equal(result.source, "live");
    assert.equal(result.imageUrl, "/ndvi/live/mostaganem_2026-11-10.png");
    assert.deepEqual(service.listRegions(), [
      { region: "Mostaganem", dates: ["2026-11-08", "2026-11-10"] },
    ]);
    assert.equal(requests, 0);
    assert.equal(statisticsRequests, 0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("refresh backfills and persists statistics for a cached live image", async () => {
  const directory = mkdtempSync(join(tmpdir(), "dzagri-ndvi-"));
  try {
    mkdirSync(join(directory, "live"));
    writeFileSync(
      join(directory, "live", "mostaganem_2026-11-10.png"),
      rgbaPng(),
    );
    let imageRequests = 0;
    let statisticsRequests = 0;
    const cdse = {
      fetchNdviPng: async () => {
        imageRequests += 1;
        return rgbaPng();
      },
      fetchAverageNdvi: async () => {
        statisticsRequests += 1;
        return 0.453;
      },
    };
    const service = createMonitoringService(
      [preparedImage("Mostaganem", "2026-11-08")],
      liveOptions(directory, cdse),
    );
    const refreshed = await service.refreshNDVI("Mostaganem", "2026-11-10");
    assert.equal(refreshed.source, "live");
    assert.equal(refreshed.averageNDVI, 0.453);
    assert.equal(imageRequests, 0);
    assert.equal(statisticsRequests, 1);

    const restartedService = createMonitoringService(
      [preparedImage("Mostaganem", "2026-11-08")],
      liveOptions(directory, cdse),
    );
    const cached = await restartedService.getNDVI("Mostaganem", "2026-11-10");
    assert.equal(cached.averageNDVI, 0.453);
    assert.equal(statisticsRequests, 1);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("refresh without a date selects the latest catalog image and caches it", async () => {
  const directory = mkdtempSync(join(tmpdir(), "dzagri-ndvi-"));
  try {
    let imageRequests = 0;
    const service = createMonitoringService(
      [preparedImage("Mostaganem", "2026-11-08")],
      liveOptions(
        directory,
        {
          listAvailableDates: async (_bbox, from, to) => {
            assert.equal(from, "2025-12-12");
            assert.equal(to, "2026-12-12");
            return ["2026-11-10", "2026-11-08"];
          },
          fetchNdviPng: async () => {
            imageRequests += 1;
            return rgbaPng();
          },
          fetchAverageNdvi: async () => 0.42,
        },
        { now: () => Date.UTC(2026, 11, 12) },
      ),
    );
    const result = await service.refreshNDVI("Mostaganem");
    assert.equal(result.source, "live");
    assert.equal(result.date, "2026-11-10");
    assert.equal(result.averageNDVI, 0.42);
    assert.equal(imageRequests, 1);
    assert.deepEqual(service.listRegions(), [
      { region: "Mostaganem", dates: ["2026-11-08", "2026-11-10"] },
    ]);
  } finally {
    resetMonitoringLiveGuardsForTests();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("NDVI status discloses availability but never credentials", () => {
  const service = createMonitoringService([], {
    liveEnabled: () => true,
    credentialsConfigured: () => true,
  });
  const status = service.getStatus();
  const serialized = JSON.stringify(status);
  assert.deepEqual(status, {
    liveEnabled: true,
    credentialsConfigured: true,
    regionsWithBbox: ["Mostaganem"],
  });
  assert.equal(serialized.includes("CDSE_CLIENT_SECRET"), false);
  assert.equal(serialized.includes("test-client-secret"), false);
});

test("simultaneous live requests for a region and date are deduplicated", async () => {
  const directory = mkdtempSync(join(tmpdir(), "dzagri-ndvi-"));
  try {
    let requests = 0;
    const service = createMonitoringService(
      [preparedImage("Mostaganem", "2026-11-10")],
      liveOptions(directory, {
        fetchNdviPng: async () => {
          requests += 1;
          await new Promise((resolve) => setTimeout(resolve, 10));
          return rgbaPng();
        },
      }),
    );
    const [first, second] = await Promise.all([
      service.getNDVI("Mostaganem", "2026-11-10"),
      service.getNDVI("Mostaganem", "2026-11-10"),
    ]);
    assert.equal(first.source, "live");
    assert.equal(second.source, "live");
    assert.equal(requests, 1);
  } finally {
    resetMonitoringLiveGuardsForTests();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("hourly live request cap returns a prepared fallback", async () => {
  const directory = mkdtempSync(join(tmpdir(), "dzagri-ndvi-"));
  try {
    resetMonitoringLiveGuardsForTests();
    let requests = 0;
    const service = createMonitoringService(
      [preparedImage("Mostaganem", "2026-01-01")],
      liveOptions(
        directory,
        {
          fetchNdviPng: async () => {
            requests += 1;
            return rgbaPng();
          },
        },
        { now: () => 1_000_000 },
      ),
    );
    for (let offset = 0; offset < 21; offset += 1) {
      const current = new Date(Date.UTC(2026, 1, 1) + offset * 86_400_000);
      const date = current.toISOString().slice(0, 10);
      await service.getNDVI("Mostaganem", date);
    }
    assert.equal(requests, 20);
    const limited = await service.getNDVI("Mostaganem", "2026-03-01");
    assert.equal(limited.source, "prepared");
    assert.equal(limited.fallbackReason, "error");
  } finally {
    resetMonitoringLiveGuardsForTests();
    rmSync(directory, { recursive: true, force: true });
  }
});
