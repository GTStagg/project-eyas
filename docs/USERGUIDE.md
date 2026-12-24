# User guide

Hands-on guide to **Eyas** for the three operator personas it serves: **SOC analyst**, **Falcon administrator**, and **IR analyst**.

Unofficial — not a CrowdStrike product. For the architecture overview see [`README.md`](../README.md). For deployment see [`DEPLOYMENT.md`](./DEPLOYMENT.md) (Docker) or [`STANDALONE.md`](./STANDALONE.md) (bundled zip).

---

## The menu at a glance

The menu is on the left (behind the menu button on a phone). **Today** and **Chat** sit on top; everything else is grouped by what you're doing:

| Group | Pages |
|---|---|
| **Respond** | Detections, Hosts, Cases, Quarantined files, Response history |
| **Look up** | Host report, Indicator, Log search, MalQuery |
| **Threats** | Vulnerabilities, Adversaries, Threat report, Leaked data, AI use |
| **Protection** | Prevention policies, Identity, Assets, Data protection, Correlation rules, Workflows |
| **Reports** | Daily briefing, Decision log, Scorecard, Cost |
| **Settings** | Settings, Setup checklist, Status, and two developer pages: Agent toolbox and Blueprint |

The menu remembers which groups you leave open, and shrinks to icons if you want the room. Press **Ctrl+K** (Cmd+K) to jump to a page, look up a host or indicator, or ask the agent.

Items hide automatically when the underlying Falcon API scope isn't granted on the tenant.

---

## SOC analyst — start of shift

Start on **Today** (`/inbox`). It groups open detections by the host or person they belong to and puts the ones that need you first. The most urgent one is already open beside the list, with what was detected, the command behind it, and the buttons to act: **Investigate** (read-only, runs in the background) and **IR**, then **False positive**, **True positive** and **Remind me**. A verdict shows what will change in Falcon and waits for your confirmation. From the keyboard, J and K move, F, T and R open those three. A true positive stays open in Falcon, so its host moves to **Confirmed, still to clean up** with a list of what's left, and stays there until you close the detections, in Falcon or by asking in chat. Ones older than 14 days are behind a link in that section. Once a verdict on a host reaches Falcon, **Find more of the same** lists the other open detections there with the same file, account and command, and one confirmation covers them all. For a true positive you can also tick different activity there, after reading its command. To decide only part of a host, use **Decide only some, by time or kind**: drag across a burst on its timeline or tick a kind, read what that covers, and confirm. Click any file or account for a quick look at where else it shows up. If the same file, command or account shows up on another host, it says so. Press ? for every keyboard shortcut.

Every hand-off button (Triage, IR, Reconstruct, Tune, Patch, …) opens Chat with a **confirmation card**, not a wall of text. The card states in plain English what the action will do and why (e.g. *"Run guided incident response on WIN-ACCT-01 — contains the host, hunts persistence, and cleans confirmed threats; every step asks for your approval"*). You review, then click **Start**. If you want to see exactly what the agent is being told, expand **Instructions**; if you'd rather hand-edit it, **Edit as message**. Nothing runs until you Start.

### 1. Open Detections (`/queue`) for the full list

Three buckets, ranked composite-score (severity × recency × per-host concentration × uncontained-critical bonus):

- **Work these first** — score ≥ 15 and fresh. Work these first.
- **Next up** — fresh and below the cutoff. Work after top.
- **Open for more than a week** — collapsed by default, separate review.

Each row shows the detection summary, host (with containment chip), severity, age, and tactic. Endpoint detections (`epp` source) and IDP rows are merged into one queue with a source chip. Identity-overlay enrichment is auto-attached: any top-bucket EPP row whose last-logged-in user has an open IDP detection or HIGH/CRITICAL identity risk score gets a sky / red `IdentityOverlapChip`.

### 2. Get a written summary

5 sections — Executive verdict / 🔥 Top priorities / 🔁 Likely campaigns / 💤 Safe to defer / 🛠 Tuning candidates. Click **Write summary** below the list to run; takes 30–60s. The agent already saw the same data the table shows, so it won't tell you something the rows can't already prove.

### 3. Check **Linked across hosts** if it appears

Cross-host clustering by SHA-256 / image+technique / lateral-by-user. **Show spread** lists every host and account it was detected on in 30 days, in order, without the agent. **Reconstruct** hands off to chat with the cluster pre-injected — useful when you suspect "is this one thing or many things?"

### 4. Per-row **Triage** button

Hands off to chat with a focused primer that includes the row context (composite_id, AID for endpoint rows, samAccountName for identity rows, and identity overlay for top-bucket rows). The agent claims the detection as `in_progress` server-side first (so multiple analysts don't double-work it), then proceeds.

### 5. Per-row **IR** button

Same hand-off shape, different action — kicks the agentic IR workflow (see IR analyst section). Endpoint rows run host IR; identity rows show **Identity IR** (the user-account workflow with an endpoint cascade). The chip is always present; it's only *live* on a host/user that can actually run it and when IR is configured — otherwise it's greyed with a reason (see the IR analyst section for the three states).

### Other places to start

- **`/briefing`** — One-page send-to-stakeholder report. Print as PDF, post to a webhook, or schedule via the `SCHEDULES` env (`daily-briefing` job runs at the operator's chosen cadence). Not for interactive triage; use `/queue` for that.
- **`/`** Chat — Free-form. The empty state is deliberately bare: a one-line intro and three one-click starter prompts. Use it for cross-module questions and write actions that don't fit a dedicated surface; for start-of-shift triage, open `/queue` first.

---

## Falcon administrator — posture and hygiene

### Vulnerability triage and patching

**`/vulnerabilities`** is the daily focus. Three totals at the top, counted across the whole tenant:
1. **Being exploited** — open vulnerabilities known to be used in attacks: on CISA's Known Exploited Vulnerabilities list, or marked actively used by Falcon. Patch these first.
2. **Critical or high risk** — by CrowdStrike's ExPRT rating, regardless of CVSS
3. **Open in total**

Click a total to load that list.

Each table row carries a `KEV` chip and an `exploit:active` / `exploit:public` chip when the CVE record indicates known exploitation, so the per-row "why is this scary?" reads at a glance without expanding the row.

Toggle `by-patch / flat / by-host` view. Filter chips (CISA KEV / exploited / has-fix / stale).

A **See which CVEs are tied to a named adversary** link sits below the table for the optional Falcon Intel × Spotlight cross-reference (`/vulnerabilities/adversary-exposure`). Falcon Intel CVE→actor coverage is sparse — treat that surface as enrichment, not as the primary triage lens.

Per-row **Patch** button proposes an RTR script from the curated catalog and runs it through the patch-plan flow with dry-run preview, host-target validation, and per-host approval gates. The catalog covers 25+ high-impact remediations across Windows, Linux (distro-agnostic apt/dnf/yum), and macOS PKG installs.

### Hosts inventory

**`/hosts`** is search-and-act, not pre-load:
- **Find a host** — debounced hostname search (substring FQL on `hostname`)
- **At-risk** — hosts with open critical/high vulns from the last 72h
- **Isolated** — current containment list
- **Host group report** — click **Write report** for a posture review (group inventory + sample membership + posture flags + recommended actions). Pair with `/vulnerabilities` to plan staged rollouts.
- **Per-group expandable table** — lazy-loads up to 100 members per group on expand

Per-row buttons on host rows: **Host report** (a read-only deep-dive) and **IR**.

### Prevention policy posture

**`/prevention`** — every prevention policy with a posture flag for anything `disabled` or in `*_detect_only`. Use this to find the gap between "we have detection coverage" and "we're actually preventing the thing." Requires `Prevention Policies (Read)` scope on the API client.

The page shows total/disabled/detect-only summary tiles, a per-platform breakdown, and a row table with ML and Cloud AV detection/prevention values per policy. Detect-only is `detection != DISABLED && prevention == DISABLED`.

### Identity posture

**`/identity`** — risky users, active IDP detections, sensor enforcement modes, policy posture. Click **Write report** (no longer auto-runs — saves tokens). 5-section decision document:
- 🔥 Risky identities (high risk-score)
- 🚨 Active IDP detections (last 14d, status open, tactic-bearing only — drops "Policy rule match" enforcement noise by default)
- 🛡 Sensor posture (DC enforcement modes, status causes)
- 📋 Policy rule summary
- Recommended actions

Filter overrides exposed if you need to include enforcement events or closed status.

### Fusion workflow posture

**`/workflows`** — Fusion SOAR definition + recent execution audit. Click **Write report**. Inventory + recent runs + failure flags + recommended actions. Read-only — Fusion edits still go through the Falcon console.

---

## IR analyst — incident response

### The IR workflow lives in chat

There is no dedicated IR page. The **IR** chip on `/queue` and `/hosts` rows hands off to chat. The chip is always visible so you know where IR lives: it's **live (amber)** on a Windows host with Real Time Response when IR is configured; **greyed with a tooltip** on a host that can't run it (non-Windows / RTR disabled); and **greyed, linking to Settings** when IR hasn't been set up for the environment. Clicking a live chip opens Chat with a confirmation card ("Run guided incident response on \<name\>"); click **Start** to begin.

Behind the card, the agent receives:

> Run the agentic IR workflow on host \<name\> (AID \<aid\>). Load the playbook with `extras_ir_workflow_playbook` and proceed.

The agent loads the playbook, then walks five phases. **Every write is gated by per-tool approval** — phase boundaries are not gates.

| Phase | Action | Writes? |
|---|---|---|
| **0 — Discovery** | Live RTR introspection: process tree (with delivery-vector classifier verdict), services, autoruns (HKLM Run / RunOnce / Wow6432Node…\Run / Winlogon), scheduled tasks, recent EventLog, plus a thorough RAT-install NGSIEM scan (17-product catalog) catching sibling AnyDesk-class installs the cheap Process script misses | none |
| **1 — Quarantine** | Add host to the quarantine group (operator-configured). Optionally network-contain. | gated |
| **2 — Remediation** | Per-action dry-run preview, then real run. Cleanup primitives (14 today): kill process, delete file, quarantine file (forensics-preserving), delete folder, stop/delete service, remove scheduled task, remove run-key, remove IFEO hijack, remove WMI persistence, set registry value (hardening reverts), disable local user, force logoff, block outbound IP, uninstall AnyDesk. | gated |
| **3 — Verification** | Re-run Phase 0 reads, confirm artifacts gone | none |
| **4 — Release / Hold** | Lift agent-applied containment, remove from quarantine group, restore each *static* original group. Dynamic groups self-restore via assignment_rule FQL. | gated |

**Sacred-state invariants the playbook enforces:**
- `contained_at_start` vs `agent_contained` — Phase 4 only lifts containment the agent itself applied. Operator-applied containment is never touched.
- Dynamic groups never re-added — the API rejects it; assignment_rule FQL re-evaluates within minutes.

### Incident report from an engagement

Every engagement is recorded under **Response history** (`/ir-runs`) — an audit trail keyed by host and start time. Open one for the technical replay (phase-by-phase tool calls, outcome, guardrails, per-turn breakdown). That view is for the responding analyst; the leadership write-up is one click away.

At the top of any engagement's detail page, click **Generate report**. A layered incident report streams in place:

- a plain-language **executive summary** for leadership on top, then
- full technical detail below — engagement timeline, affected host, response actions by phase, detections & evidence, human oversight & guardrails, what's still open, and recommendations.

The report is written **only from the engagement record this console captured** — no new Falcon calls — so it reflects exactly what happened during the response and can't stall on an upstream query. Capture it with **Print / PDF** or post it to a **webhook**, the same as the daily briefing; **Regenerate** rewrites it. The report is scoped to the active tenant — open an engagement that ran under a different tenant and you'll see a "switch tenant" note instead of the button.

### Identity IR workflow

If the actor is a domain account, the **Identity IR** button on `/queue` IDP rows kicks a parallel workflow that pivots on `samAccountName` instead of AID. Five phases mirror the host workflow but the cascade runs the host IR sub-workflow on each recently-active machine for the user (top 3–5).

Note: Falcon API can't toggle account-enabled — that's AD/IdP, not Falcon. The playbook has an `enabled_at_start` field but it's informational only.

### One-off pivot

**`/pivot`** — paste a hash, IP, domain, or URL. Auto-detects type. Default mode (**Cross-source lookup**) fans out across Falcon Intel + custom IOC list + tenant detections + 30 days of NGSIEM telemetry. For file hashes only, switch to **Execution lineage** mode (Threat Graph — every host that ran it, layered with Intel and detections).

**`/hosts/<name>`** — click any hostname in Eyas. The page shows open detections, what to patch first and what's been done there. **Write report** runs a deep-dive (recent detections, open vulns, RTR snapshot, identity exposure). Two-round structure: independent reads in parallel, then dependent reads + per-host RTR. Typical ~6 iterations.

---

## Hunt and free-form work

- **`/intel`** — Threat actors with evidence in your tenant. **Write report** runs a 90-day deterministic enrichment server-side and joins it against Falcon Intel: (1) every detection's `has_adversary` / `adversary_ids` resolves to the canonical actor record (ground truth — same signal the Console uses for actor labels), (2) extracted hashes / domains / IPs reverse-lookup through Falcon Intel indicators (corroboration), (3) detection text is scanned for actor aliases (FANCY BEAR / APT28 / Conti / REvil / etc.) as a heuristic fallback. The agent only synthesizes the bundle; no per-detection LLM fan-out. Each evidence row in the report carries provenance so the operator can tell `falcon-attribution` (ground truth) from `text-mention` (heuristic). Above the report, **Seen in your tenant this week** lists recent indicators found in your data; **Investigate** hands one to chat. Indicators not seen here are one click away.
- **`/ngsiem`** — Natural-language → CQL translation, plus 60+ curated battle-tested playbooks organized by MITRE phase (under "Curated playbooks"). Run a playbook one-click; or type a question and let the agent compose the CQL.
- **`/recon`** — Domain or email exposure across breaches, dark-web posts, paste sites, Telegram. One Recon corpus, faceted by `source_category`.
- **`/malquery`** — Hash lineage across CrowdStrike's malware research corpus. Up to 25 hashes per run.

### Chat starter prompts

The chat empty state offers three one-click starter prompts as a jumping-off point:

- Hosts with an open Critical vulnerability and a recent detection (cross-module synthesis)
- This week's detections by tactic and host (weekly threat picture)
- Run the agentic IR workflow on a host (approval-gated write workflow)

These are just seeds — chat takes any prompt. Lean on it for multi-tool synthesis no dedicated surface composes and for write actions, all gated by approval. For single-surface questions (host deep-dive, hash provenance, identity posture, NGSIEM hunt, persistence cleanup), use the dedicated surface — the host's page, `/pivot`, `/identity`, `/ngsiem`, the IR workflow.

---

## Approval gates — write tools

Every write action stops the agent loop until the operator approves or denies. Decision is `allow / deny / timeout` (5-minute timeout is distinct from denial). The approval modal shows the tool name, full input arguments, and a brief description of impact.

Write tools today: containment (apply / lift), host group membership add/remove, custom IOC add, prevention policy edit (gated), firewall rule add/edit, RTR script execution (patching + cleanup catalogs), detection status updates (verdict transitions only — `in_progress` claims bypass the gate intentionally because they're bookkeeping, not verdicts).

Two principles:
1. **Pre-flight validate over surfacing raw upstream errors.** Spend an extra read API call to validate preconditions (group type, host eligibility, IOC pre-existence). Operator tokens cost more than API calls.
2. **No redundant custom coverage.** Don't propose a custom IOC/IOA when Falcon Intel or cloud reputation already covers the behavior. Chat enforces a `falcon_search_indicators` + `falcon_search_iocs` precheck before any `falcon_add_ioc`.

---

## Accountability and reporting

Two surfaces answer the questions leadership asks — *what has this console done for my tenant, and where is my posture heading?*

### Decision log (`/decisions`)

What the AI proposed, what you decided, and what happened in Falcon: verdicts from Today, plans you approved, and every request you allowed or denied in chat or during an incident response. Search it, filter it, open a row for the details, and export what's shown as a spreadsheet. "Falcon confirmed it" means Eyas read the change back; "No error returned" means Falcon accepted it and nobody checked again. Eyas has one shared sign-in, so the log can't say which person decided.

### Daily record

Falcon only shows today's totals, so Eyas writes them down once a day while it's running. It reads counts only, uses no Claude credit, and keeps them in Eyas's own database. Turn it on or off with **Record every day** on `/scorecard`, or press **Record today now**. It covers the environment you're working in, so a day when Eyas wasn't running, or was on another environment, is a gap. The **Daily record** card on `/status` shows the latest capture and whether it was complete.

### Operations scorecard (`/scorecard`)

How the tenant's numbers move, and what this console has done over the trailing 30 days:

- **New detections each day** — by severity, for 30 or 90 days, counted by Falcon.
- **Where things stand** — a line for each daily total: open detections, hosts involved, vulnerabilities being exploited, critical vulnerabilities, devices without a sensor, open cases.
- **Incident response** — incident-response engagements run, median time to close, detections resolved, and actions reviewed (allowed / declined / expired), each compared with the prior 30 days.
- **Work done with Claude** — chats and reports run and a per-area breakdown (chat, briefings, investigations, hunts, …).

Everything is scoped to the active tenant and none of it uses AI. The lines start on the second recorded day.

---

## Cost transparency

**`/cost`** — token spend per surface, per model, per day, with monthly projection. The console caches the Anthropic prompt (tools block + system prompts) with a 1h TTL on chat (sessions gap minutes between turns) and 5m default on one-shot agentic surfaces. Output tokens are 12% of total cost; chat is 68% of total spend.

Stop a long-running agent with the **Stop** button — it cancels the SSE stream, aborts the Anthropic message, and logs the partial usage to the cost ledger so aborted runs still show up in spend.

---

## When to use the console vs the Falcon UI

| Task | Use the console | Use Falcon UI |
|---|---|---|
| Triage open detections | ✅ `/queue` (campaigns + identity overlay + agent brief) | |
| Browse raw detection list | | ✅ — Falcon's filters are richer |
| Investigate a single host | ✅ The host's page or chat | |
| Manage host groups | ✅ for posture overview / agent-driven membership writes | ✅ for one-off rule edits |
| Patch from Spotlight | ✅ — curated catalog + dry-run | |
| Edit a Fusion workflow | | ✅ — Falcon UI only |
| Adjust a prevention policy | ✅ for posture audit | ✅ for the actual edit |
| NGSIEM ad-hoc query | ✅ — curated playbook library is unique | ✅ for visualization-rich saved searches |
| Identity IR | ✅ — endpoint cascade + agentic workflow | |
| Pull a daily briefing for stakeholders | ✅ — print/email/webhook | |
| Write up an incident for leadership | ✅ `/ir-runs` → Generate incident report | |
| See what the console has done / posture trend | ✅ `/scorecard`, `/decisions` | |

The console is best at agentic synthesis and write workflows that compose multiple modules. The Falcon UI is best at single-purpose deep dives and rich visualization.
