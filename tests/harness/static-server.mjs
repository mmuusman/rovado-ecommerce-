// Serves the production build the way vercel.json asks Vercel to: redirects, rewrites, clean URLs, headers and a real 404.
// `/_db` and `/_api` are passed to the local database API and payment server. Test use only.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { gzipSync } from "node:zlib";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".xml": "application/xml", ".txt": "text/plain", ".webmanifest": "application/manifest+json" };
/** Converts the subset of Vercel's path syntax used in this project into a regular expression. */
export const toRegex = (source) => new RegExp(`^${source.replace(/:(\w+)\(([^)]+)\)/g, "(?<$1>$2)").replace(/\/:(\w+)\*/g, "(?:/(?<$1>.*))?").replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`);

export async function startStatic({ dist, config, port = 0, proxies = {} }) {
  const conf = JSON.parse(fs.readFileSync(config, "utf8"));
  const compile = (list) => list.map((r) => ({ ...r, re: toRegex(r.source) }));
  const redirects = compile(conf.redirects), rewrites = compile(conf.rewrites), headerRules = compile(conf.headers);
  const cache = new Map();
  const find = (p) => { for (const c of [p, `${p}.html`, path.join(p, "index.html")]) { const f = path.join(dist, c); if (f.startsWith(dist) && fs.existsSync(f) && fs.statSync(f).isFile()) return f; } return null; };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost"); const p = decodeURIComponent(url.pathname);
    const proxy = Object.entries(proxies).find(([prefix]) => p.startsWith(`${prefix}/`));
    if (proxy) {
      const target = new URL(req.url.slice(proxy[0].length), proxy[1]);
      return req.pipe(http.request(target, { method: req.method, headers: { ...req.headers, host: target.host } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }).on("error", () => { res.writeHead(502); res.end(); }));
    }
    for (const r of headerRules) if (r.re.test(p)) for (const h of r.headers) res.setHeader(h.key, h.value.replace("; upgrade-insecure-requests", "")); // plain HTTP locally
    const redirect = redirects.find((r) => r.re.test(p));
    if (redirect) { res.writeHead(308, { Location: redirect.destination + url.search }); return res.end(); }
    let file = p.endsWith(".html") || p === "/404" ? null : find(p), status = 200;
    if (!file && rewrites.some((r) => r.re.test(p))) file = find("/app");
    if (!file) { file = find("/404"); status = 404; }
    if (!cache.has(file)) { const raw = fs.readFileSync(file); cache.set(file, { raw, gz: /\.(html|js|css|svg|json|xml|txt|webmanifest)$/.test(file) ? gzipSync(raw) : null }); }
    const { raw, gz } = cache.get(file); const zipped = gz && (req.headers["accept-encoding"] ?? "").includes("gzip");
    if (!res.hasHeader("Cache-Control")) res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
    res.writeHead(status, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream", Vary: "Accept-Encoding", ...(zipped && { "Content-Encoding": "gzip" }) });
    res.end(req.method === "HEAD" ? undefined : zipped ? gz : raw);
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}`, stop: () => { server.closeAllConnections(); return new Promise((r) => server.close(r)); } };
}
