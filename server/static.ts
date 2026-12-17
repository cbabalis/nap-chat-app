import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import type { Context } from "hono";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json",
  ".txt": "text/plain; charset=utf-8",
};

async function fileIfExists(file: string) {
  try {
    const s = await stat(file);
    return s.isFile() ? s : null;
  } catch {
    return null;
  }
}

/**
 * Serves the built client. Unknown paths without a file extension fall back to index.html
 * (client-side routes); anything under /api never reaches this.
 */
export function staticHandler(rootDir: string) {
  const root = path.resolve(rootDir);
  return async (c: Context) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD") return c.text("Method Not Allowed", 405);

    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(c.req.url).pathname);
    } catch {
      return c.text("Bad Request", 400);
    }
    if (pathname.includes("\0")) return c.text("Bad Request", 400);

    let file = path.join(root, pathname);
    if (file !== root && !file.startsWith(root + path.sep)) return c.text("Not Found", 404);

    let info = pathname.endsWith("/") ? null : await fileIfExists(file);
    if (!info && !path.extname(pathname)) {
      file = path.join(root, "index.html");
      info = await fileIfExists(file);
    }
    if (!info) return c.text("Not Found", 404);

    const ext = path.extname(file).toLowerCase();
    const headers = new Headers({
      "Content-Type": TYPES[ext] ?? "application/octet-stream",
      "Content-Length": String(info.size),
      ETag: `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`,
      // Hashed build assets never change; everything else (index.html, sw.js, manifest) must
      // be revalidated so an update reaches phones promptly.
      "Cache-Control": pathname.startsWith("/assets/")
        ? "public, max-age=31536000, immutable"
        : "no-cache",
    });
    if (c.req.header("if-none-match") === headers.get("ETag")) {
      return new Response(null, { status: 304, headers });
    }
    if (c.req.method === "HEAD") return new Response(null, { status: 200, headers });
    return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, {
      status: 200,
      headers,
    });
  };
}
