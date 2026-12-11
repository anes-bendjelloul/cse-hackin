"use client";

import { useMemo } from "react";
import L from "leaflet";
import { MapContainer, Marker, Popup, TileLayer } from "react-leaflet";
import type { Farm } from "@/types";

export default function FarmMapCanvas({ farms }: { farms: Farm[] }) {
  const markerIcon = useMemo(
    () =>
      L.divIcon({
        className: "",
        html: '<span class="map-marker" aria-hidden="true"></span>',
        iconSize: [14, 14],
        iconAnchor: [7, 7],
      }),
    [],
  );
  const firstFarm = farms[0];
  const center: [number, number] =
    firstFarm && firstFarm.latitude !== null && firstFarm.longitude !== null
      ? [firstFarm.latitude, firstFarm.longitude]
      : [28.0339, 1.6596];

  return (
    <MapContainer
      center={center}
      key={`${center[0]}-${center[1]}`}
      scrollWheelZoom={false}
      zoom={farms.length ? 6 : 4}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {farms.map((farm) =>
        farm.latitude !== null && farm.longitude !== null ? (
          <Marker
            icon={markerIcon}
            key={farm.plotId}
            position={[farm.latitude, farm.longitude]}
          >
            <Popup>
              <strong>{farm.name}</strong>
              <br />
              {farm.crop} · {farm.areaHectares} ha
              {farm.region ? <><br />{farm.region}</> : null}
            </Popup>
          </Marker>
        ) : null,
      )}
    </MapContainer>
  );
}
