"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { URL } = require("node:url");

const HOST = process.env.HOST || "0.0.0.0";
const PORT = parseInteger(process.env.PORT, 8080);
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, "data"));
const LEADERBOARD_FILE = path.join(DATA_DIR, "leaderboard.json");
const DEFAULT_LIMIT = parseInteger(process.env.LEADERBOARD_LIMIT, 10);
const RAW_BASE_PATH = process.env.BASE_PATH || "/";
const BASE_PATH = normalizeBasePath(RAW_BASE_PATH);

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".eot": "application/vnd.ms-fontobject"
};

const STATIC_ROOTS = new Set(["js", "meta", "style"]);
let writeQueue = Promise.resolve();

function parseInteger(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function normalizeBasePath(value) {
  if (!value || value === "/") {
    return "/";
  }

  const normalized = `/${String(value).trim().replace(/^\/+|\/+$/g, "")}`;
  return normalized === "/" ? "/" : normalized;
}

function stripBasePath(pathname) {
  if (BASE_PATH === "/") {
    return pathname;
  }

  if (pathname === BASE_PATH) {
    return "/";
  }

  if (pathname.startsWith(`${BASE_PATH}/`)) {
    return pathname.slice(BASE_PATH.length);
  }

  return null;
}

function sendJson(response, statusCode, payload) {
  const body = JSON.stringify(payload, null, 2);
  response.writeHead(statusCode, {
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(body);
}

function sendText(response, statusCode, message) {
  response.writeHead(statusCode, {
    "Content-Type": "text/plain; charset=utf-8",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(message);
}

function isPowerOfTwo(value) {
  return value > 0 && (value & (value - 1)) === 0;
}

function compareEntries(left, right) {
  return (
    right.score - left.score ||
    right.maxTile - left.maxTile ||
    left.durationMs - right.durationMs ||
    left.moves - right.moves ||
    String(left.createdAt || "").localeCompare(String(right.createdAt || ""))
  );
}

function sanitizeEntry(input) {
  const rawName = typeof input.name === "string" ? input.name.trim() : "";
  const score = Number(input.score);
  const maxTile = Number(input.maxTile);
  const moves = Number(input.moves);
  const durationMs = Number(input.durationMs);

  if (rawName.length < 2 || rawName.length > 20) {
    throw new Error("Player name must be between 2 and 20 characters.");
  }

  if (!Number.isInteger(score) || score < 0 || score > 1000000000) {
    throw new Error("Score must be a non-negative integer.");
  }

  if (!Number.isInteger(maxTile) || maxTile < 2 || maxTile > 131072 || !isPowerOfTwo(maxTile)) {
    throw new Error("Max tile must be a valid power of two.");
  }

  if (!Number.isInteger(moves) || moves < 0 || moves > 1000000) {
    throw new Error("Moves must be a non-negative integer.");
  }

  if (!Number.isInteger(durationMs) || durationMs < 0 || durationMs > 86400000) {
    throw new Error("Duration must be between 0 and 86400000 milliseconds.");
  }

  return {
    name: rawName,
    normalizedName: rawName.toLowerCase(),
    score,
    maxTile,
    moves,
    durationMs
  };
}

function normalizeLeaderboard(payload) {
  const entries = Array.isArray(payload && payload.entries) ? payload.entries : [];

  return {
    updatedAt: typeof payload?.updatedAt === "string" ? payload.updatedAt : null,
    entries: entries
      .filter((entry) => entry && typeof entry.name === "string" && typeof entry.normalizedName === "string")
      .map((entry) => ({
        id: typeof entry.id === "string" ? entry.id : crypto.randomUUID(),
        name: entry.name.trim(),
        normalizedName: entry.normalizedName,
        score: Number.isInteger(entry.score) ? entry.score : 0,
        maxTile: Number.isInteger(entry.maxTile) ? entry.maxTile : 2,
        moves: Number.isInteger(entry.moves) ? entry.moves : 0,
        durationMs: Number.isInteger(entry.durationMs) ? entry.durationMs : 0,
        createdAt: typeof entry.createdAt === "string" ? entry.createdAt : new Date().toISOString()
      }))
      .sort(compareEntries)
  };
}

async function ensureLeaderboardFile() {
  await fsp.mkdir(DATA_DIR, { recursive: true });

  try {
    await fsp.access(LEADERBOARD_FILE, fs.constants.F_OK);
  } catch (error) {
    const initialPayload = JSON.stringify({ updatedAt: null, entries: [] }, null, 2);
    await fsp.writeFile(LEADERBOARD_FILE, initialPayload, "utf8");
  }
}

async function readLeaderboard() {
  await ensureLeaderboardFile();

  try {
    const raw = await fsp.readFile(LEADERBOARD_FILE, "utf8");
    return normalizeLeaderboard(JSON.parse(raw));
  } catch (error) {
    return { updatedAt: null, entries: [] };
  }
}

function queueWrite(operation) {
  const run = writeQueue.then(operation, operation);
  writeQueue = run.catch(() => undefined);
  return run;
}

async function writeLeaderboard(leaderboard) {
  return queueWrite(async () => {
    const payload = JSON.stringify(leaderboard, null, 2);
    await fsp.writeFile(LEADERBOARD_FILE, payload, "utf8");
  });
}

function presentEntry(entry, rank) {
  return {
    rank,
    name: entry.name,
    score: entry.score,
    maxTile: entry.maxTile,
    moves: entry.moves,
    durationMs: entry.durationMs,
    createdAt: entry.createdAt
  };
}

function isBetterEntry(candidate, current) {
  return compareEntries({
    createdAt: current.createdAt,
    durationMs: candidate.durationMs,
    maxTile: candidate.maxTile,
    moves: candidate.moves,
    score: candidate.score
  }, current) < 0;
}

async function getLeaderboard(limit) {
  const safeLimit = Math.min(Math.max(limit || DEFAULT_LIMIT, 1), 50);
  const leaderboard = await readLeaderboard();

  return {
    updatedAt: leaderboard.updatedAt,
    totalPlayers: leaderboard.entries.length,
    entries: leaderboard.entries.slice(0, safeLimit).map((entry, index) => presentEntry(entry, index + 1))
  };
}

async function submitLeaderboardScore(payload) {
  const candidate = sanitizeEntry(payload);
  const leaderboard = await readLeaderboard();
  const now = new Date().toISOString();
  const existingIndex = leaderboard.entries.findIndex((entry) => entry.normalizedName === candidate.normalizedName);

  let accepted = false;
  let savedEntry;

  if (existingIndex === -1) {
    accepted = true;
    savedEntry = {
      id: crypto.randomUUID(),
      ...candidate,
      createdAt: now
    };
    leaderboard.entries.push(savedEntry);
  } else {
    const existing = leaderboard.entries[existingIndex];

    if (isBetterEntry(candidate, existing)) {
      accepted = true;
      savedEntry = {
        ...existing,
        ...candidate,
        createdAt: now
      };
      leaderboard.entries[existingIndex] = savedEntry;
    } else {
      savedEntry = existing;
    }
  }

  leaderboard.entries.sort(compareEntries);
  leaderboard.updatedAt = accepted ? now : leaderboard.updatedAt;

  if (accepted) {
    await writeLeaderboard(leaderboard);
  }

  const rank = leaderboard.entries.findIndex((entry) => entry.normalizedName === candidate.normalizedName) + 1;

  return {
    accepted,
    totalPlayers: leaderboard.entries.length,
    rank,
    entry: presentEntry(savedEntry, rank)
  };
}

async function readRequestJson(request) {
  return new Promise((resolve, reject) => {
    let rawBody = "";

    request.on("data", (chunk) => {
      rawBody += chunk;
      if (rawBody.length > 1024 * 1024) {
        reject(new Error("Request body is too large."));
        request.destroy();
      }
    });

    request.on("end", () => {
      try {
        resolve(rawBody ? JSON.parse(rawBody) : {});
      } catch (error) {
        reject(new Error("Invalid JSON payload."));
      }
    });

    request.on("error", reject);
  });
}

function resolveStaticFile(pathname) {
  if (pathname === "/" || pathname === "/index.html") {
    return path.join(__dirname, "index.html");
  }

  const safePath = path.posix.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, "");
  const segments = safePath.split("/").filter(Boolean);

  if (segments.length === 1 && segments[0] === "favicon.ico") {
    return path.join(__dirname, "favicon.ico");
  }

  if (!segments.length || !STATIC_ROOTS.has(segments[0])) {
    return null;
  }

  const resolvedPath = path.resolve(__dirname, ...segments);
  if (!resolvedPath.startsWith(path.resolve(__dirname))) {
    return null;
  }

  return resolvedPath;
}

async function serveStaticFile(response, filePath) {
  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile()) {
      sendText(response, 404, "Not found");
      return;
    }

    const extension = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[extension] || "application/octet-stream";
    const stream = fs.createReadStream(filePath);
    const isDynamicAsset = extension === ".html" || extension === ".css" || extension === ".js";

    response.writeHead(200, {
      "Cache-Control": isDynamicAsset ? "no-cache" : "public, max-age=604800, immutable",
      "Content-Type": contentType,
      "X-Content-Type-Options": "nosniff"
    });

    stream.pipe(response);
    stream.on("error", () => sendText(response, 500, "Unable to read file."));
  } catch (error) {
    sendText(response, 404, "Not found");
  }
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
    const routedPath = stripBasePath(url.pathname);

    if (routedPath === null) {
      sendText(response, 404, "Not found");
      return;
    }

    if (request.method === "GET" && routedPath === "/api/health") {
      sendJson(response, 200, { ok: true, timestamp: new Date().toISOString() });
      return;
    }

    if (request.method === "GET" && routedPath === "/api/leaderboard") {
      const limit = parseInteger(url.searchParams.get("limit"), DEFAULT_LIMIT);
      const leaderboard = await getLeaderboard(limit);
      sendJson(response, 200, leaderboard);
      return;
    }

    if (request.method === "POST" && routedPath === "/api/leaderboard") {
      const payload = await readRequestJson(request);
      const result = await submitLeaderboardScore(payload);
      sendJson(response, result.accepted ? 201 : 200, result);
      return;
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      sendText(response, 405, "Method not allowed");
      return;
    }

    const staticFile = resolveStaticFile(routedPath);
    if (!staticFile) {
      sendText(response, 404, "Not found");
      return;
    }

    if (request.method === "HEAD") {
      response.writeHead(200);
      response.end();
      return;
    }

    await serveStaticFile(response, staticFile);
  } catch (error) {
    const statusCode = error.message && error.message.startsWith("Player name") ? 400 :
      error.message && (error.message.startsWith("Score") || error.message.startsWith("Max tile") || error.message.startsWith("Moves") || error.message.startsWith("Duration") || error.message.startsWith("Invalid JSON")) ? 400 :
      error.message && error.message.startsWith("Request body") ? 413 :
      500;

    const message = statusCode === 500 ? "Internal server error." : error.message;
    sendJson(response, statusCode, { error: message });
  }
});

server.listen(PORT, HOST, async () => {
  await ensureLeaderboardFile();
  console.log(`2048 Arena is running on http://${HOST}:${PORT}`);
});
