"use client";

import { useEffect, type ReactNode } from "react";
import dynamic from "next/dynamic";
import styles from "./HotspotMap.module.css";

export type Position = [number, number];
export type MapMode = "results" | "karnataka" | "india";
const KARNATAKA_CENTER: Position = [15.3173, 75.7139];
const INDIA_CENTER: Position = [20.5937, 78.9629];

const MapContainer = dynamic(() => import("react-leaflet").then((mod) => mod.MapContainer), { ssr: false });
const TileLayer = dynamic(() => import("react-leaflet").then((mod) => mod.TileLayer), { ssr: false });
const ZoomControl = dynamic(() => import("react-leaflet").then((mod) => mod.ZoomControl), { ssr: false });
export const CircleMarker = dynamic(() => import("react-leaflet").then((mod) => mod.CircleMarker), { ssr: false });
export const Popup = dynamic(() => import("react-leaflet").then((mod) => mod.Popup), { ssr: false });

const MapView = dynamic(() => import("react-leaflet").then(({ useMap }) =>
  function MapView({ positions, view, singleZoom }: { positions: Position[]; view: { mode: MapMode }; singleZoom: number }) {
    const map = useMap();
    useEffect(() => {
      function fitSelection() {
        if (view.mode === "results" && positions.length > 1) {
          map.fitBounds(positions, { padding: [32, 34], maxZoom: singleZoom, animate: false });
        } else if (view.mode === "results" && positions.length === 1) {
          map.setView(positions[0], singleZoom, { animate: false });
        } else if (view.mode === "india") {
          map.setView(INDIA_CENTER, 5, { animate: false });
        } else {
          map.setView(KARNATAKA_CENTER, 7, { animate: false });
        }
      }
      fitSelection();
      const observer = new ResizeObserver(() => {
        map.invalidateSize({ pan: false });
        fitSelection();
      });
      observer.observe(map.getContainer());
      return () => observer.disconnect();
    }, [map, positions, view, singleZoom]);
    return null;
  }),
{ ssr: false });

export default function CaseMapCanvas({ positions, view, singleZoom, children }: {
  positions: Position[]; view: { mode: MapMode }; singleZoom: number; children: ReactNode;
}) {
  return (
    <MapContainer center={KARNATAKA_CENTER} zoom={7} zoomControl={false}
                  className={styles.leaflet} maxBounds={[[6, 67], [37, 98]]}
                  maxBoundsViscosity={.8} scrollWheelZoom={false}>
      <MapView positions={positions} view={view} singleZoom={singleZoom} />
      <ZoomControl position="topright" />
      <TileLayer url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"
                 attribution="Esri, HERE, Garmin, © OpenStreetMap contributors" maxNativeZoom={16} />
      <TileLayer url="https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}"
                 maxNativeZoom={16} opacity={.8} />
      {children}
    </MapContainer>
  );
}
