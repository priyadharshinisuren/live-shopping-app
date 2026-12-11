const DEFAULT = import.meta.env.VITE_API || "http://localhost:8000";
export const DEFAULT_API = DEFAULT;
export const getApi = () => localStorage.getItem("api") || DEFAULT;
export const setApi = (v) => (v ? localStorage.setItem("api", v.trim().replace(/\/$/, "")) : localStorage.removeItem("api"));
export const wsUrl = () => getApi().replace(/^http/, "ws");
export async function api(path, opts = {}) {
  const t = localStorage.getItem("token");
  const r = await fetch(getApi() + path, {
    ...opts,
    headers: { "Content-Type": "application/json", ...(t && { Authorization: `Bearer ${t}` }) },
    body: opts.body && JSON.stringify(opts.body),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof d.detail === "string" ? d.detail : "Check your details and try again");
  return d;
}
export const inr = (n) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
