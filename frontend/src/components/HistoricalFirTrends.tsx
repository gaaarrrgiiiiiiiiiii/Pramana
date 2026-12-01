"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/apiFetch";
import styles from "./HistoricalFirTrends.module.css";

type ReportCount = { reporting_area: string; year: number; count: number };

const integer = new Intl.NumberFormat("en-IN");

export default function HistoricalFirTrends() {
  const [counts, setCounts] = useState<ReportCount[] | null>(null);
  const [error, setError] = useState("");
  const [area, setArea] = useState("");

  useEffect(() => {
    let active = true;
    void apiFetch<{ counts: ReportCount[] }>("/api/historical-fir", {
      token: sessionStorage.getItem("token"),
    }).then((result) => {
      if (!active) return;
      if (result.ok) setCounts(result.data.counts);
      else setError(result.error);
    });
    return () => { active = false; };
  }, []);

  const areas = [...new Set(counts?.map((row) => row.reporting_area))].sort();
  const byYear = new Map<number, number>();
  for (const row of counts ?? []) {
    if (!area || row.reporting_area === area) {
      byYear.set(row.year, (byYear.get(row.year) ?? 0) + row.count);
    }
  }
  const years = [...byYear.keys()].sort((a, b) => a - b);
  const values = [...byYear.values()];
  const maximum = Math.max(0, ...values);
  const total = values.reduce((sum, count) => sum + count, 0);

  return (
    <section className={styles.panel} aria-labelledby="historical-fir-title">
      <div className={styles.header}>
        <h3 id="historical-fir-title">Historical FIR reports</h3>
        {areas.length > 1 && (
          <label>Reporting area
            <select value={area} onChange={(event) => setArea(event.target.value)}>
              <option value="">All assigned areas</option>
              {areas.map((name) => <option key={name}>{name}</option>)}
            </select>
          </label>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {!error && counts === null && <p role="status">Loading historical counts…</p>}
      {counts?.length === 0 && <p>No historical FIR counts are available for your assigned areas.</p>}
      {total > 0 && (
        <>
          <p className={styles.total}>
            <strong>{integer.format(total)}</strong> reports in the source file
            <span>{area || (areas.length === 1 ? areas[0] : "All assigned areas")} · {years[0]}–{years.at(-1)}</span>
          </p>
          <ul className={styles.chart} aria-label="FIR reports by year">
            {years.map((year) => {
              const count = byYear.get(year) ?? 0;
              return (
                <li key={year}>
                  <span>{year}</span>
                  <div className={styles.track} aria-hidden="true">
                    <div className={styles.bar} style={{ width: `${100 * count / maximum}%` }} />
                  </div>
                  <span>{integer.format(count)}</span>
                </li>
              );
            })}
          </ul>
          <p className={styles.note}>Counts reflect the years and reporting areas covered by the source file.</p>
        </>
      )}
    </section>
  );
}
