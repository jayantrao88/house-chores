// Reads and writes JSON files in the private data repo through the GitHub contents API.
import { DATA_OWNER, DATA_REPO } from "./config.js";

// "api_base" in localStorage points the app at a local mock server for testing.
const API = `${localStorage.getItem("api_base") || "https://api.github.com"}/repos/${DATA_OWNER}/${DATA_REPO}/contents/`;

export const getToken = () => localStorage.getItem("gh_token");

const headers = () => ({
  Authorization: `Bearer ${getToken()}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
});

const b64decode = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, "")), (c) => c.charCodeAt(0)));
const b64encode = (str) => {
  let bin = "";
  new TextEncoder().encode(str).forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
};

export async function readJSON(path, fallback) {
  const r = await fetch(API + path, { headers: headers(), cache: "no-store" });
  if (r.status === 404) return { data: fallback, sha: null };
  if (r.status === 401) throw new Error("GitHub rejected the access token. Re-enter it in Settings.");
  if (!r.ok) throw new Error(`Could not read ${path} (GitHub ${r.status})`);
  const j = await r.json();
  return { data: JSON.parse(b64decode(j.content)), sha: j.sha };
}

// Read-modify-write with retries, so two phones saving at once don't overwrite each other.
export async function updateJSON(path, fallback, change, message) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data, sha } = await readJSON(path, fallback);
    const next = change(structuredClone(data));
    const body = { message, content: b64encode(JSON.stringify(next, null, 1) + "\n"), ...(sha ? { sha } : {}) };
    const r = await fetch(API + path, { method: "PUT", headers: headers(), body: JSON.stringify(body) });
    if (r.ok) return next;
    if (r.status !== 409 && r.status !== 422) throw new Error(`Could not save ${path} (GitHub ${r.status})`);
    await new Promise((res) => setTimeout(res, 500 * (attempt + 1)));
  }
  throw new Error(`Could not save ${path} after several tries`);
}

async function listDir(path) {
  const r = await fetch(API + path, { headers: headers(), cache: "no-store" });
  if (r.status === 404) return [];
  if (!r.ok) throw new Error(`Could not list ${path} (GitHub ${r.status})`);
  return (await r.json()).map((f) => f.name);
}

export async function loadAll() {
  const [tasks, members, files] = await Promise.all([
    readJSON("tasks.json", []),
    readJSON("members.json", []),
    listDir("completions"),
  ]);
  const months = files.filter((n) => n.endsWith(".json"));
  const parts = await Promise.all(months.map((n) => readJSON(`completions/${n}`, [])));
  return { tasks: tasks.data, members: members.data, completions: parts.flatMap((p) => p.data) };
}

// Completions are stored one file per month, e.g. completions/2026-12.json
export const monthFile = (localDate) => `completions/${localDate.slice(0, 7)}.json`;
