// Vercel serverless entry: every /api/* request is rewritten here (see vercel.json).
import { handleApi } from "../server/core.mjs";

export default async function handler(req, res) {
  const url = new URL(req.url ?? "/", "http://localhost");
  // The rewrite passes the original path as ?path=… — rebuild /api/<path>.
  const p = url.searchParams.get("path");
  if (p !== null) {
    url.searchParams.delete("path");
    url.pathname = `/api/${p.replace(/^\/+/, "")}`;
  }
  return handleApi(req, res, url);
}
