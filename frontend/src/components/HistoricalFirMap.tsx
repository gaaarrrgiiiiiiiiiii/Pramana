"use client";

import { useEffect, useMemo, useState } from "react";
import { Crosshair, Layers, MapPin } from "lucide-react";
import { apiFetch, type NetworkData, type QueryAnswer } from "@/lib/apiFetch";
import CaseMapCanvas, { CircleMarker, Popup, type Position } from "./CaseMapCanvas";
import styles from "./HotspotMap.module.css";

type MapOptions = { areas: string[]; years: number[]; categories: string[] };
type Hotspot = { reporting_area: string; count: number; latitude: number; longitude: number };
type MapResult = { total: number; hotspots: Hotspot[]; graph: NetworkData };
type Marker = { center: Position; areas: Map<string, number>; count: number };
const integer = new Intl.NumberFormat("en-IN");

export default function HistoricalFirMap({ initialFilters, onCountChange, onGraphChange }: {
  initialFilters?: QueryAnswer["raw_data"]["historical_filters"];
  onCountChange: (count: number | null) => void;
  onGraphChange: (graph: NetworkData | null) => void;
}) {
  const [options, setOptions] = useState<MapOptions | null>(null);
  const [optionsError, setOptionsError] = useState("");
  const [loaded, setLoaded] = useState<{ key: string; data?: MapResult; error?: string } | null>(null);
  const [area, setArea] = useState(initialFilters?.district ?? "");
  const [year, setYear] = useState(initialFilters?.year?.toString() ?? "");
  const [category, setCategory] = useState(initialFilters?.crime_group.toUpperCase() ?? "");
  const [view, setView] = useState<{ mode: "results" }>({ mode: "results" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void apiFetch<MapOptions>("/api/historical-fir/map-options", { token: sessionStorage.getItem("token") })
      .then((result) => {
        if (!active) return;
        if (result.ok) {
          setOptions(result.data);
          setOptionsError("");
        } else setOptionsError(result.error);
      });
    return () => { active = false; };
  }, [attempt]);

  const params = new URLSearchParams();
  if (area) params.set("district", area);
  if (year) params.set("year", year);
  if (category) params.set("crime_group", category);
  const path = "/api/historical-fir/map?" + params;
  const key = attempt + ":" + path;
  useEffect(() => {
    let active = true;
    void apiFetch<MapResult>(path, { token: sessionStorage.getItem("token") }).then((result) => {
      if (active) setLoaded(result.ok ? { key, data: result.data } : { key, error: result.error });
    });
    return () => { active = false; };
  }, [key, path]);

  const matching = loaded?.key === key ? loaded : null;
  const years = options?.years ?? [];
  const areas = options?.areas ?? [];
  const categories = options?.categories ?? [];
  const selection = useMemo(() => {
    const markers = new Map<string, Marker>();
    let mapped = 0;
    for (const row of matching?.data?.hotspots ?? []) {
      const center: Position = [row.latitude, row.longitude];
      const key = center.join(",");
      const marker = markers.get(key) ?? { center, areas: new Map<string, number>(), count: 0 };
      marker.areas.set(row.reporting_area, (marker.areas.get(row.reporting_area) ?? 0) + row.count);
      marker.count += row.count;
      mapped += row.count;
      markers.set(key, marker);
    }
    return { markers, positions: [...markers.values()].map((marker) => marker.center), mapped };
  }, [matching]);

  const total = matching?.data?.total;
  const graph = matching?.data?.graph ?? null;
  useEffect(() => { onCountChange(total ?? null); }, [onCountChange, total]);
  useEffect(() => { onGraphChange(graph); }, [onGraphChange, graph]);
  const largest = Math.max(1, ...[...selection.markers.values()].map((marker) => marker.count));
  const period = year || (years.length ? `${years[0]}–${years.at(-1)}` : "Historical FIRs");
  const outsideCoverage = years.length > 0 && !!year && !years.includes(Number(year));
  const error = optionsError || matching?.error;

  return (
    <div className={styles.mapPanel}>
      <div className={styles.filters}>
        <select className={styles.categoryFilter} aria-label="Historical category" value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">All crime groups</option>
          {category && !categories.includes(category) && <option disabled value={category}>{category}</option>}
          {categories.map((name) => <option key={name}>{name}</option>)}
        </select>
        <select aria-label="Reporting area" value={area} onChange={(event) => setArea(event.target.value)}>
          <option value="">All assigned areas</option>
          {area && !areas.includes(area) && <option disabled value={area}>{area}</option>}
          {areas.map((name) => <option key={name}>{name}</option>)}
        </select>
        <select aria-label="Historical year" value={year} onChange={(event) => setYear(event.target.value)}>
          <option value="">All years</option>
          {year && !years.includes(Number(year)) && <option disabled value={year}>{year} · outside coverage</option>}
          {years.map((value) => <option key={value}>{value}</option>)}
        </select>
      </div>
      {error ? (
        <div className={styles.notice} role="alert">{error} <button type="button" onClick={() => setAttempt((value) => value + 1)}>Retry</button></div>
      ) : !options || !matching ? <p className={styles.notice} role="status">Loading historical FIRs…</p>
        : outsideCoverage ? <p className={styles.notice} role="status">No FIR data for {year}. Coverage is {years[0]}–{years.at(-1)}.</p>
        : total === 0 ? <p className={styles.notice} role="status">No reportable FIRs match these filters.</p>
        : selection.markers.size === 0 && total !== undefined && (
          <p className={styles.notice} role="status">
            <strong>{integer.format(total)} {total === 1 ? "FIR matches" : "FIRs match"}.</strong>{" "}
            No hotspot dots to plot. Each dot needs at least 10 reports with usable coordinates in the same grid cell.
          </p>
        )}
      <div className={styles.canvas}>
        <CaseMapCanvas positions={selection.positions} view={view} singleZoom={11}>
          {[...selection.markers].map(([key, marker]) => (
            <CircleMarker key={key} center={marker.center}
                          radius={6 + 15 * Math.sqrt(marker.count / largest)}
                          pathOptions={{ color: "#bbffdb", fillColor: "#19da76", fillOpacity: .82, weight: 2.5 }}>
              <Popup>
                <strong>{marker.areas.size === 1 ? marker.areas.keys().next().value : "Reporting areas"}</strong>
                <p>{integer.format(marker.count)} FIR reports · {period}</p>
                <p>{category || "All crime groups"}</p>
                {marker.areas.size > 1 && (
                  <ul>{[...marker.areas].map(([name, count]) => <li key={name}>{name} · {integer.format(count)}</li>)}</ul>
                )}
              </Popup>
            </CircleMarker>
          ))}
        </CaseMapCanvas>
        <div className={styles.mapControls}>
          <button type="button" className={styles.fit} disabled={!selection.markers.size} onClick={() => setView({ mode: "results" })}>
            <Crosshair size={14} aria-hidden="true" /> Fit hotspots
          </button>
        </div>
        {selection.markers.size > 0 && (
          <details className={styles.legend} open>
            <summary><Layers size={13} aria-hidden="true" /> Hotspot clusters</summary>
            <ul><li><span style={{ background: "#19da76" }} /> Larger circles show higher counts</li></ul>
          </details>
        )}
      </div>
      <div className={styles.footer}>
        <span><MapPin size={14} aria-hidden="true" /><strong>{selection.markers.size}</strong>{" "}
          {selection.markers.size === 1 ? "cluster" : "clusters"}</span>
        <span>{total !== undefined ? `${integer.format(selection.mapped)} of ${integer.format(total)} reports represented by dots` : "Approximate locations"}</span>
      </div>
    </div>
  );
}
