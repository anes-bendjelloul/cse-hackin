"use client";

import { useEffect, useState } from "react";
import type { NDVIResult } from "@dzagri/shared";

function displayDate(date: string) {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00.000Z`));
}

export function NdviViewer({
  result,
  compact = false,
}: {
  result: NDVIResult;
  compact?: boolean;
}) {
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageError(false);
  }, [result.imageUrl]);

  return (
    <figure className={`ndvi-viewer${compact ? " ndvi-viewer-compact" : ""}`}>
      <div className="ndvi-image-frame">
        {imageError ? (
          <p className="field-hint" role="alert">
            Could not load this image. Try another date.
          </p>
        ) : (
          <img
            alt={`Sentinel-2 L2A NDVI image for ${result.region} on ${result.date}`}
            className="ndvi-image"
            loading="lazy"
            onError={() => setImageError(true)}
            src={result.imageUrl}
          />
        )}
      </div>
      <figcaption className="ndvi-image-caption">
        {result.region} · {displayDate(result.date)}
      </figcaption>
    </figure>
  );
}
