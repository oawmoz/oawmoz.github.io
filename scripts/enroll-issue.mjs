// Autonomous enrollment bot for the "Enroll a site" issue form.
// Runs from the trusted main branch on issues.opened, issues.edited, and /retry comments.
// It audits one public HTTPS URL, appends it to seeds.txt when the audit is clean,
// triggers the benchmark workflow, comments the result, and closes the issue on success.
import { auditUrls, normalizeUrl } from "./benchmark.mjs";

const token = process.env.GITHUB_TOKEN;
const [owner, repo] = String(process.env.GITHUB_REPOSITORY || "").split("/");
const issueNumber = Number(process.env.ISSUE_NUMBER || 0);
const API = "https://api.github.com";
const MARKER = "<!-- oaw-enroll-bot -->";
const MAX_SEEDS = 500;
const DIRECTORY_URL = "https://oawmoz.github.io/";

if (!token || !owner || !repo || !issueNumber) {
  console.error("GITHUB_TOKEN, GITHUB_REPOSITORY, and ISSUE_NUMBER are required.");
  process.exit(1);
}

async function api(path, { method = "GET", body } = {}) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "oaw-enroll-bot",
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!response.ok) {
    const error = new Error(
      `${method} ${path} failed: ${response.status} ${typeof data === "string" ? data : JSON.stringify(data)}`,
    );
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

async function getRepoText(path) {
  const file = await api(`/repos/${owner}/${repo}/contents/${path}?ref=main`);
  if (!file || typeof file.content !== "string") throw new Error(`${path} has no content`);
  return {
    sha: file.sha,
    text: Buffer.from(file.content.replace(/\n/g, ""), "base64").toString("utf8"),
  };
}

function seedLines(text) {
  return String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
}

function seedUrls(text) {
  return [...new Set(seedLines(text).map(normalizeUrl).filter(Boolean))];
}

function extractUrl(body) {
  const text = String(body || "").replace(/\r\n/g, "\n");
  const section = text.match(/^###\s*Site URL\s*\n+([^\n#]+)/im);
  if (section) return section[1].trim().replace(/^[<`"']+|[>`"']+$/g, "").trim();
  // Fallback for a manually opened issue with the [Enroll] title.
  const fallback = text.match(/https:\/\/[^\s<>()]+/i);
  return fallback ? fallback[0].replace(/[.,;]+$/, "") : "";
}

async function upsertComment(markdown) {
  const body = `${MARKER}\n${markdown}`;
  const comments = await api(`/repos/${owner}/${repo}/issues/${issueNumber}/comments?per_page=100`);
  const existing = Array.isArray(comments)
    ? comments.find(
        (comment) =>
          comment.user?.login === "github-actions[bot]" && String(comment.body || "").includes(MARKER),
      )
    : null;
  if (existing) {
    return api(`/repos/${owner}/${repo}/issues/comments/${existing.id}`, {
      method: "PATCH",
      body: { body },
    });
  }
  return api(`/repos/${owner}/${repo}/issues/${issueNumber}/comments`, {
    method: "POST",
    body: { body },
  });
}

async function closeIssue() {
  await api(`/repos/${owner}/${repo}/issues/${issueNumber}`, {
    method: "PATCH",
    body: { state: "closed", state_reason: "completed" },
  });
}

const requirements = [
  "The site URL is public `https://` and stays on public HTTPS through redirects.",
  "`agent-manifest.json` answers HTTP 200 with an `Access-Control-Allow-Origin` header.",
  "Every `networks[]` entry has `name`, `front_man`, and `hocon`; the network file answers HTTP 200 with CORS.",
  "The network file is valid JSON or HOCON; JSON networks have a `tools[]` entry named for `front_man`.",
  "Instruction text does not match a prompt-injection or exfiltration pattern.",
];

async function reject(message, fixes = []) {
  const lines = [
    "## Not enrolled yet",
    "",
    message,
    "",
    ...(fixes.length ? ["**What to fix:**", ...fixes.map((item) => `- ${item}`), ""] : []),
    "**Clean-audit requirements**",
    ...requirements.map((item) => `- ${item}`),
    "",
    `Full guide: [CONTRIBUTING.md](https://github.com/${owner}/${repo}/blob/main/CONTRIBUTING.md)`,
    "",
    "After you fix the site, comment `/retry` on this issue (or edit and save it) to run the audit again.",
  ];
  await upsertComment(lines.join("\n"));
}

function successComment({ url, site, alreadySeeded, dispatched, added }) {
  const rows = [
    ["Site URL", `\`${url}\``],
    ["Network", `\`${site.network_name}\``],
    ["Front agent", `\`${site.front_man}\``],
    ["Category", site.category_path.join(" / ")],
    ["Conformance", `${site.conformance_score}/100`],
    ["Manifest latency", `${site.latency_ms} ms`],
    ["CORS", "pass"],
    ["Safety scan", "pass"],
  ];
  const intro = alreadySeeded
    ? `The live audit passed for \`${url}\`. The URL was already in \`seeds.txt\`, so no new seed line was added.`
    : added
      ? `The live audit passed for \`${url}\`. The URL is now in \`seeds.txt\`.`
      : `The live audit passed for \`${url}\`.`;
  const next = dispatched
    ? "The benchmark run is queued now. The listing usually appears in `index.json` and on the directory within 1–2 minutes (every 6 hours at the latest)."
    : "The immediate refresh could not be queued; the scheduled benchmark run will add the listing within 6 hours.";
  return [
    "## Enrolled ✅",
    "",
    intro,
    "",
    "| Field | Value |",
    "| --- | --- |",
    ...rows.map(([key, value]) => `| ${key} | ${value} |`),
    "",
    next,
    "",
    `- Live directory: ${DIRECTORY_URL}`,
    `- Index feed: ${DIRECTORY_URL}index.json`,
    "",
    "**Make your listing work for partner agents:** add the `oaw_directory` binding to `links.json`, copy `directory-bridge.json` into your site root, and append the ping directive to your front agent instructions. See [CONTRIBUTING.md](https://github.com/" +
      owner +
      "/" +
      repo +
      "/blob/main/CONTRIBUTING.md).",
  ].join("\n");
}

async function main() {
  const issue = await api(`/repos/${owner}/${repo}/issues/${issueNumber}`);
  if (!issue || issue.state !== "open") {
    console.log("Issue is not open; nothing to do.");
    return;
  }
  if (!/^\[enroll\]/i.test(String(issue.title || "").trim())) {
    console.log("Issue title is not an [Enroll] title; nothing to do.");
    return;
  }
  if (issue.user?.login === "github-actions[bot]") {
    console.log("Bot-authored issue; nothing to do.");
    return;
  }

  const raw = extractUrl(issue.body);
  if (!raw) {
    await reject(
      "I could not find a URL in the **Site URL** field. Open the **Enroll a site** form again, or edit this issue so the `### Site URL` section contains your HTTPS address.",
    );
    return;
  }
  if (raw.length > 400) {
    await reject("The Site URL is too long. Use the site root or a short HTTPS path.");
    return;
  }
  const normalized = normalizeUrl(raw);
  if (!normalized) {
    await reject(`\`${raw}\` is not a valid public \`https://\` URL.`);
    return;
  }
  let parsed;
  try {
    parsed = new URL(raw.trim());
  } catch {
    await reject(`\`${raw}\` is not a valid URL.`);
    return;
  }
  if (parsed.search || parsed.hash || parsed.username || parsed.password) {
    await reject(
      "Remove the query string, fragment, or login details from the Site URL.",
      [`Use the plain site address: \`${normalized}\``],
    );
    return;
  }
  if (parsed.port && parsed.port !== "443") {
    await reject(
      "Use the default HTTPS port (443). The directory only enrolls sites on the standard `https://` address.",
      [`Use: \`${parsed.protocol}//${parsed.hostname}${parsed.pathname.endsWith("/") ? parsed.pathname : `${parsed.pathname}/`}\``],
    );
    return;
  }

  const seedsFile = await getRepoText("seeds.txt");
  const seeded = seedUrls(seedsFile.text);
  let listed = [];
  try {
    const indexFile = await getRepoText("index.json");
    const index = JSON.parse(indexFile.text);
    listed = (Array.isArray(index.sites) ? index.sites : []).map((site) => normalizeUrl(site.url)).filter(Boolean);
  } catch (error) {
    console.warn(`Could not read index.json: ${error.message}`);
  }

  if (listed.includes(normalized)) {
    await upsertComment(
      [
        "## Already listed",
        "",
        `\`${normalized}\` is already in the directory index.`,
        "",
        `- Live listing page: ${DIRECTORY_URL}`,
        `- Index feed: ${DIRECTORY_URL}index.json`,
        "",
        "If the listing needs a correction, open a regular issue or pull request.",
      ].join("\n"),
    );
    await closeIssue();
    return;
  }

  const alreadySeeded = seeded.includes(normalized);
  if (!alreadySeeded && seeded.length >= MAX_SEEDS) {
    await reject("The seed list is full. A maintainer must review new seeds before more can be added.");
    return;
  }

  console.log(`Auditing ${normalized} for issue #${issueNumber}`);
  const [result] = await auditUrls([normalized]);
  if (!result || !result.ok) {
    const reason = result?.reason || "The audit could not complete.";
    await reject(`The live audit could not verify \`${normalized}\`.`, [`**Audit result:** ${reason}`]);
    return;
  }

  const site = result.site;
  const problems = [];
  if (!site.cors_valid) {
    problems.push(
      "**CORS:** the manifest or a network file did not return an `Access-Control-Allow-Origin` header.",
    );
  }
  if (!site.safety_passed) {
    problems.push(
      "**Safety scan:** instruction text matched a prompt-injection or exfiltration pattern. Remove that instruction and try again.",
    );
  }
  if (problems.length) {
    await reject(`The live audit reached \`${normalized}\`, but the site did not pass cleanly.`, problems);
    return;
  }

  let added = alreadySeeded;
  if (!alreadySeeded) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      const fresh = await getRepoText("seeds.txt");
      if (seedUrls(fresh.text).includes(normalized)) {
        added = true;
        break;
      }
      const newText = `${fresh.text.replace(/\s*$/, "")}\n${normalized}\n`;
      try {
        await api(`/repos/${owner}/${repo}/contents/seeds.txt`, {
          method: "PUT",
          body: {
            message: `feat: enroll ${parsed.hostname} (issue #${issueNumber})`,
            content: Buffer.from(newText, "utf8").toString("base64"),
            sha: fresh.sha,
            branch: "main",
          },
        });
        added = true;
        break;
      } catch (error) {
        if ((error.status === 409 || error.status === 422) && attempt < 3) {
          await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
          continue;
        }
        throw error;
      }
    }
  }
  if (!added) throw new Error("Could not add the seed after three attempts.");

  let dispatched = false;
  try {
    await api(`/repos/${owner}/${repo}/dispatches`, {
      method: "POST",
      body: { event_type: "enrollment", client_payload: { issue: issueNumber, url: normalized } },
    });
    dispatched = true;
  } catch (error) {
    console.warn(`Could not dispatch the benchmark workflow: ${error.message}`);
  }

  await upsertComment(successComment({ url: normalized, site, alreadySeeded, dispatched, added }));
  await closeIssue();
  console.log(
    `Enrolled ${normalized}. seedAdded=${!alreadySeeded} dispatched=${dispatched} issue=#${issueNumber}`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
