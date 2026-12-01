/**
 * server.js — Simple static file server for Zoho Catalyst Slate.
 *
 * Next.js with output: "export" generates a static `out/` folder.
 * Slate doesn't support `next start` in static export mode, so this
 * lightweight HTTP server serves the pre-built static assets.
 *
 * Port is provided by Slate via $ZC_SLATE_PORT env variable.
 */
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.ZC_SLATE_PORT || process.env.PORT || 3000);
const OUT_DIR = fileURLToPath(new URL("./out", import.meta.url));
const HOST = process.env.ZC_SLATE_PORT ? "0.0.0.0" : "127.0.0.1";

const MIME_TYPES = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "application/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".webp": "image/webp",
  ".txt": "text/plain",
};

function serveFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/html" });
      res.end("<h1>404 Not Found</h1>");
    } else {
      res.writeHead(200, { "Content-Type": contentType });
      res.end(data);
    }
  });
}

const server = http.createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" });
    return res.end();
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    res.writeHead(400);
    return res.end();
  }
  const filePath = path.resolve(OUT_DIR, "." + pathname);
  const relativePath = path.relative(OUT_DIR, filePath);
  if (relativePath.split(path.sep)[0] === ".." || path.isAbsolute(relativePath) || /[:\\\0]/.test(pathname)) {
    res.writeHead(404);
    return res.end();
  }

  // Check if file exists
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    return serveFile(res, filePath);
  }

  // Try with .html extension (Next.js static export generates /page.html)
  if (relativePath && fs.existsSync(filePath + ".html")) {
    return serveFile(res, filePath + ".html");
  }

  // Try /index.html inside directory
  const indexPath = path.join(filePath, "index.html");
  if (fs.existsSync(indexPath)) {
    return serveFile(res, indexPath);
  }

  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not found");
});

server.listen(PORT, HOST, () => {
  console.log(`Pramana UI static server running on port ${PORT}`);
  console.log(`Serving from: ${OUT_DIR}`);
});
