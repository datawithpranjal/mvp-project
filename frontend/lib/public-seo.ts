import type { Metadata } from "next";

export const TDF_ORIGIN = "https://thedatafoundry.in";
export const PERSONAL_ORIGIN = "https://datawithpranjal.com";

// Only the bare personal homepage is a separate site. Never reflect a request host.
export function discoveryOrigin(host: string | null) {
  return host?.toLowerCase().split(":")[0] === "datawithpranjal.com"
    ? PERSONAL_ORIGIN
    : TDF_ORIGIN;
}

export const publicPages = [
  "/", "/scenarios", "/labs", "/roadmap", "/roadmap/2027", "/pricing",
  "/labs/sql", "/labs/python", "/labs/pyspark", "/labs/airflow", "/labs/aws",
  "/labs/azure", "/labs/gcp", "/labs/data-modelling", "/system-design",
  "/projects", "/projects/ecommerce-pipeline"
] as const;

export function tdfMetadata(path: typeof publicPages[number] | `/scenarios/${string}`): Metadata {
  return { alternates: { canonical: TDF_ORIGIN + path } };
}
