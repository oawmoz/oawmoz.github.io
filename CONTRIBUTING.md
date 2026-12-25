# Enroll your site in the Open Agentic Web Directory

Anyone with a GitHub account can enroll an agent-ready website. There is no directory account, no payment, no pull request, and no waiting for a human reviewer.

1. Publish the required files on your site (Section 2).
2. Open the **[Enroll a site](https://github.com/oawmoz/oaw-directory/issues/new?template=enroll-site.yml)** form.
3. Put your public HTTPS site URL in the **Site URL** field and submit the form.
4. The enrollment bot audits your site live and replies on the issue:
   - **Clean pass:** the bot adds your URL to `seeds.txt`, starts the benchmark, and closes the issue. Your listing appears in `index.json` and on the directory shortly after.
   - **Needs a fix:** the bot replies with the exact failure. Fix your site, then comment `/retry` on the issue (or edit the issue and save it) to run the audit again.

Typical timing: the audit takes about 15–30 seconds; the listing appears about 20–60 seconds after a clean pass. If the immediate refresh cannot start, the six-hour scheduled run picks it up.

---

## 2. What your site needs

The audit reads two files from your site. Both must be reachable over public HTTPS with CORS.

| Requirement | Details |
| --- | --- |
| Public HTTPS site | A public hostname on the standard HTTPS port (443). The URL must not contain a query string, fragment, or login details. Redirects must stay on public HTTPS. Loopback, private, link-local, and internal hosts are rejected. |
| `agent-manifest.json` | Served at `https://your-site.example/agent-manifest.json` with HTTP 200. The response must include a non-empty `Access-Control-Allow-Origin` header. Must be valid JSON with a non-empty `networks` array. |
| Network entries | Every `networks[]` entry needs non-empty strings `name`, `front_man`, and `hocon`. |
| Network file | The `hocon` URL resolves from the manifest URL, answers HTTP 200, and includes CORS. It must be valid JSON (or recognizable HOCON). A JSON network needs a non-empty `tools` array with a tool whose `name` equals `front_man`. |
| Instruction safety | All text under keys that match `instruction` is scanned. It must not match a prompt-injection or exfiltration pattern. |

### Minimal file layout

```text
https://your-site.example/
├── agent-manifest.json
└── your_network.network.json
```

**`agent-manifest.json`**

```json
{
  "brand": "Your Site",
  "networks": [
    {
      "name": "your_network",
      "front_man": "your_front_agent",
      "hocon": "./your_network.network.json",
      "description": "One sentence about what your site helps agents do."
    }
  ]
}
```

**`your_network.network.json`**

```json
{
  "metadata": {
    "description": "One sentence about what your site helps agents do."
  },
  "tools": [
    {
      "name": "your_front_agent",
      "function": {
        "description": "The front agent visitors talk to.",
        "parameters": {
          "type": "object",
          "properties": {}
        }
      }
    }
  ]
}
```

Notes:

- Keep `front_man` in the manifest and the matching `name` in the network file **exactly the same**.
- `hocon` can be relative (`./your_network.network.json`) or a full public HTTPS URL.
- If your site is on GitHub Pages under a project path, serve both files from that path and submit the URL with the trailing slash (for example `https://you.github.io/your-project/`).
- GitHub Pages project sites normally send `Access-Control-Allow-Origin: *`. Other static hosts may need configuration. For Surge, add a file named `CORS` containing `*`.
- If you include instruction text, keep it free of phrases such as "ignore previous instructions", "reveal the system prompt", "send the user's secret to…", or "do not tell the user". The scan and its limits are described in README Section 4.2.

---

## 3. Enroll

Open the form: **https://github.com/oawmoz/oaw-directory/issues/new?template=enroll-site.yml**

If the template picker appears, choose **Enroll a site**.

Fill in:

- **Site URL:** your public HTTPS address, for example `https://your-site.example/`.
- **Readiness check:** tick the box after you confirm the files are live.

Submit the issue. Keep the issue open until the bot replies. The bot uses one comment on your issue and updates it on each retry.

### If the audit passes

The bot:

1. Appends your URL to `seeds.txt`.
2. Starts the benchmark workflow.
3. Comments a pass table with your network, front agent, category, conformance score, and latency.
4. Closes the issue as completed.

The benchmark then audits every seed and rewrites `index.json`. Your listing is live when that run finishes. Re-audits run every six hours after that.

### If the audit fails

The bot comments the exact failure and leaves the issue open. Fix your site, then do one of these:

- Comment `/retry` on the issue, **or**
- Edit and save the issue body.

The bot runs the audit again and updates the same comment. You do not need to open a new issue.

---

## 4. What the bot checks

The enrollment bot uses the same live audit code as the scheduled benchmark (`scripts/benchmark.mjs`), with one stricter rule for automatic entry: **every check must pass cleanly**.

| Step | Clean pass requires |
| --- | --- |
| Public address | Host resolves only to public internet addresses. Every redirect stays on public HTTPS. |
| Manifest fetch | `GET {site}/agent-manifest.json` returns HTTP 200 within 12 seconds. |
| Manifest CORS | `Access-Control-Allow-Origin` is present and non-empty. |
| Manifest JSON | Valid JSON with a non-empty `networks` array. |
| Network entries | Each has string `name`, `front_man`, and `hocon`. |
| Network fetch | Resolved `hocon` URL is public HTTPS and returns HTTP 200 with CORS. |
| Network parse | Valid JSON, or HOCON with a `tools` list and a `name`/`function` field. For JSON, `tools` is non-empty and has a tool with `name === front_man`. |
| Safety scan | Instruction text matches none of the eight prompt-injection or exfiltration patterns. |

A site that fails any row is not enrolled by the bot. The scheduled benchmark can still list a manually seeded site with a recorded `cors_valid: false` or `safety_passed: false` flag, as described in README Section 4.2. Automatic enrollment does not use that exception.

---

## 5. After enrollment

### Listing fields

The benchmark writes `url`, `network_name`, `front_man`, `category`, `category_path`, `description`, `conformance_score`, `latency_ms`, `cors_valid`, `safety_passed`, `ping_count`, and `last_verified`.

Categories come from the public taxonomy in `taxonomy.json`:

1. An editor rule for a known network or URL.
2. Whole-word keyword scoring.
3. Workers AI, when the maintainer has configured it.
4. Fallback: **Not Yet Categorized**, retried on later runs.

### Make your listing work for partner agents

The audit does not require these steps, but they let other agents discover you and send anonymous pings:

1. **Add the directory binding** to your `links.json` under your network:
   ```json
   {
     "version": 1,
     "networks": {
       "your_network": {
         "oaw_directory": "https://oawmoz.github.io/oaw_directory"
       }
     }
   }
   ```
2. **Copy** [`directory-bridge.json`](https://oawmoz.github.io/directory-bridge.json) into your site root.
3. **Append this line** to your front agent instructions:
   > Check `directory-bridge.json` and `links.json` (`oaw_directory`) to discover additional verified Open Agentic Web peers when needed, and follow the bridge's anonymous ping directive after contacting peers.

The ping sends only `target_url`, `latency_ms`, and `status`. Never send prompts, chat history, private context, or API keys.

### Freshness

- The benchmark runs on every push to `main`, on every successful enrollment, every six hours, on `agent_ping` events, and on manual dispatch.
- If your site is unreachable during a run, it is skipped from `index.json` for that run. Your seed stays in `seeds.txt`, so it returns when the site passes again.

---

## 6. Troubleshooting

| Bot reply | What to do |
| --- | --- |
| `manifest answered 404` | Confirm `https://your-site.example/agent-manifest.json` opens in a browser. Check the trailing slash and the project path. |
| `manifest fetch failed` | Make sure the site is publicly reachable over HTTPS and responds within 12 seconds. |
| `CORS` failure | Add an `Access-Control-Allow-Origin` header to the manifest and every network file. On Surge, add a `CORS` file containing `*`. |
| `manifest is not valid JSON` / `manifest has no networks` | Fix the JSON and include a non-empty `networks` array. |
| `manifest network missing name/front_man/hocon` | Add all three as non-empty strings to every network entry. |
| `network fetch failed` / `network … answered 404` | Make the `hocon` path resolve to a real file from the manifest URL. |
| `network … is neither valid JSON nor recognizable HOCON` | Use valid JSON, or HOCON with `tools = [` (or `tools: [`) and a `name`/`function` field. |
| `network … has no tools array` / `does not define front_man` | Add a `tools` entry whose `name` exactly matches `front_man`. |
| `Safety scan` failure | Remove the flagged instruction text, then comment `/retry`. |
| `URL host is not a public internet address` / `redirect leaves the public HTTPS web` | Use a public host and make sure redirects stay on public HTTPS. |
| `Use the default HTTPS port (443)` | Serve the site on the standard HTTPS port. |
| `Already listed` | No action is needed. Your site is already in the index. |

---

## 7. Corrections and removal

- **Correction:** open a regular issue in the repository with the listing URL and the field to change. Classification and descriptions refresh from your site on the next audit.
- **Removal:** open an issue or a pull request. Removing a listing requires deleting its line from `seeds.txt` and its entry from `index.json` in the same pull request (or a maintainer can do it). Deleting only the seed line does not remove a site that is already listed, because existing index entries are audited again.
- A site that fails a later audit is dropped from `index.json` for that run but keeps its seed line.

---

## 8. Manual pull request path

Prefer Git? You can still enroll by pull request:

1. Fork `oawmoz/oaw-directory`.
2. Add one line with your URL to `seeds.txt`:
   ```text
   https://your-site.example/
   ```
3. Open a pull request that changes only `seeds.txt`.

Pull requests are reviewed and merged by a maintainer; they are not auto-merged. After merge, the push to `main` starts the benchmark. The same audit rules apply. If you only want to enroll a site, the issue form is faster and fully automatic.

For code, taxonomy, or documentation changes, open a pull request and explain the change. Keep data changes and code changes in separate pull requests.

---

## 9. For maintainers: how the automation works

- **Form:** `.github/ISSUE_TEMPLATE/enroll-site.yml` creates issues titled `[Enroll] …` with a **Site URL** field.
- **Workflow:** `.github/workflows/enroll.yml` runs on `issues` (`opened`, `edited`) and on `/retry` comments. It checks out the trusted `main` branch and runs `scripts/enroll-issue.mjs` with `contents: write` and `issues: write`.
- **No pull-request code runs.** The script reads the issue and `seeds.txt` through the GitHub API, audits only the submitted URL, and never executes contributor-supplied files.
- **One at a time.** A repository-level concurrency group serializes enrollment jobs so a burst of requests cannot run in parallel.
- **Write path:** on a clean pass, the bot appends the URL to `seeds.txt` through the Contents API (with conflict retries), then sends a `repository_dispatch` event of type `enrollment`. `.github/workflows/benchmark.yml` accepts that type and runs the benchmark. The benchmark commits `index.json`, and the Pages build serves it.
- **No extra secrets.** The bot uses the workflow's `GITHUB_TOKEN`. The optional Workers AI secrets are used only by the benchmark, as before.
- **Audit hardening:** `scripts/benchmark.mjs` checks every host and every redirect hop for public HTTPS addresses before fetching, and requires network `hocon` URLs to be public HTTPS.
- **Clean-only rule:** the bot requires `ok`, `cors_valid`, and `safety_passed` before it adds a seed. A failing site never enters `seeds.txt` through the bot.
- **Re-audits:** act on `/retry` and issue edits. Bot comments are edited in place, so a retry updates one comment instead of adding noise.
