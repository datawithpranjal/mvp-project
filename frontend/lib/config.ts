// Opt in only after both aliases serve the same backend and accept pending logins.
export const API_BASE_URL =
  process.env.NEXT_PUBLIC_USE_TDF_API === "true"
    ? "https://api.thedatafoundry.in"
    : process.env.NEXT_PUBLIC_API_BASE_URL ??
      process.env.NEXT_PUBLIC_BACKEND_URL ??
      "http://localhost:8000";
