"use client";

import { useState } from "react";
import styles from "./home.module.css";

// Public SQL sample, projected to the customer, status and revenue columns.
const starter: [string, string, number][] = [
  ["Asha", "Completed", 150],
  ["Asha", "Cancelled", 80],
  ["Ben", "Completed", 50],
  ["Chen", "Cancelled", 40]
];

export function RevenuePreview() {
  const [expected, setExpected] = useState(false);
  const rows = expected ? starter.filter(([, status]) => status === "Completed") : starter;
  return (
    <section className={styles.report} aria-labelledby="report-title">
      <div className={styles.meta}>
        <span>SQL / Free preview</span><span>18 min</span>
      </div>
      <h2 id="report-title">Why does Asha appear twice?</h2>
      <p>Finance wants one row per customer with completed orders. Compare the two reports.</p>
      <div className={styles.switch} role="group" aria-label="Report preview">
        <button type="button" aria-pressed={!expected} onClick={() => setExpected(false)}>Starter output</button>
        <button type="button" aria-pressed={expected} onClick={() => setExpected(true)}>Expected output</button>
      </div>
      <div aria-live="polite" aria-atomic="true">
        <div className={styles.grid}>
          <table aria-label={expected ? "Expected revenue summary" : "Starter revenue summary"}>
            <thead><tr><th>Customer</th>{!expected && <th>Status</th>}<th>{expected ? "Completed revenue" : "Revenue"}</th></tr></thead>
            <tbody>{rows.map(([name, status, value]) => (
              <tr key={name + status} className={status === "Cancelled" ? styles.cancelled : ""}>
                <td>{name}</td>{!expected && <td><i />{status}</td>}
                <td><span style={{ width: value / 1.5 + "%" }} />{value}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className={styles.total}>
          <span>{rows.length} rows · {expected ? "Completed only" : "Includes cancellations"}</span>
          <strong>Total {rows.reduce((sum, row) => sum + row[2], 0)}</strong>
        </div>
      </div>
    </section>
  );
}
