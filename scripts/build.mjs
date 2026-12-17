// Builds a searchable index.html listing all public gists of a GitHub user.
import { writeFile, mkdir } from "node:fs/promises";

const USER = process.env.GIST_USER || "CWWhitney";
// Public gists need no token, but the shared runner IPs hit the anonymous rate
// limit. Use a token when one is given, and fall back to anonymous if it is refused.
const TOKEN = process.env.GIST_TOKEN || process.env.GITHUB_TOKEN;

async function get(url, useToken) {
  const res = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "gist-index",
      ...(useToken && TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
    },
  });
  return res;
}

async function fetchPage(url) {
  let useToken = true;
  for (let attempt = 1; ; attempt++) {
    const res = await get(url, useToken);
    if (res.ok) return res.json();
    const body = await res.text();
    // A token that cannot read user gists: retry anonymously.
    if (useToken && TOKEN && [401, 403, 404].includes(res.status) && !/rate limit/i.test(body)) {
      useToken = false;
      continue;
    }
    if (attempt >= 4) throw new Error(`GitHub API ${res.status}: ${body}`);
    await new Promise((r) => setTimeout(r, attempt * 15000));
  }
}

async function fetchAll() {
  const gists = [];
  for (let page = 1; ; page++) {
    const batch = await fetchPage(
      `https://api.github.com/users/${USER}/gists?per_page=100&page=${page}`
    );
    gists.push(...batch);
    if (batch.length < 100) break;
  }
  return gists;
}

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const gists = (await fetchAll())
  .filter((g) => g.public)
  .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

const items = gists
  .map((g) => {
    const files = Object.keys(g.files);
    const title = g.description?.trim() || files[0] || g.id;
    const date = g.created_at.slice(0, 10);
    const updated = g.updated_at.slice(0, 10);
    return `<li class="gist" data-search="${esc((title + " " + files.join(" ")).toLowerCase())}">
  <a href="${esc(g.html_url)}">${esc(title)}</a>
  <div class="meta">${date}${updated !== date ? ` · updated ${updated}` : ""} · ${files.map(esc).join(", ")}</div>
</li>`;
  })
  .join("\n");

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Gists by ${esc(USER)}</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 760px; margin: 2rem auto; padding: 0 1rem; color: #1f2328; }
  h1 { margin-bottom: .25rem; }
  .sub { color: #656d76; margin-bottom: 1rem; }
  input { width: 100%; padding: .6rem; font-size: 1rem; border: 1px solid #d0d7de; border-radius: 6px; box-sizing: border-box; }
  ul { list-style: none; padding: 0; }
  .gist { padding: .75rem 0; border-bottom: 1px solid #d0d7de; }
  .gist a { font-weight: 600; text-decoration: none; color: #0969da; }
  .gist a:hover { text-decoration: underline; }
  .meta { font-size: .85rem; color: #656d76; margin-top: .15rem; }
  .hidden { display: none; }
</style>
</head>
<body>
<h1>Gists by <a href="https://gist.github.com/${esc(USER)}">${esc(USER)}</a></h1>
<div class="sub"><span id="count">${gists.length}</span> gists · updated ${new Date().toISOString().slice(0, 10)}</div>
<input id="q" type="search" placeholder="Search titles and file names…" autofocus>
<ul id="list">
${items}
</ul>
<script>
  const q = document.getElementById("q"), count = document.getElementById("count");
  const rows = [...document.querySelectorAll(".gist")];
  q.addEventListener("input", () => {
    const term = q.value.toLowerCase().trim();
    let n = 0;
    rows.forEach((r) => {
      const show = !term || r.dataset.search.includes(term);
      r.classList.toggle("hidden", !show);
      if (show) n++;
    });
    count.textContent = n;
  });
</script>
</body>
</html>
`;

await mkdir("dist", { recursive: true });
await writeFile("dist/index.html", html);
console.log(`Wrote dist/index.html with ${gists.length} gists`);
