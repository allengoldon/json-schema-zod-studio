#!/usr/bin/env python3
"""Zero-dependency static site generator for DevPulse JSON Schema, Zod & Pydantic Studio."""

from __future__ import annotations

import hashlib
import html
import json
import os
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parents[1]

SYNC_ROOT_FILES = (
    ".nojekyll",
    "index.html",
    "404.html",
    "sitemap.xml",
    "robots.txt",
    "llms.txt",
    "_headers",
    "manifest.webmanifest",
    "build-manifest.json",
)
SYNC_ROOT_DIRS = (
    "assets",
    "tools",
    "privacy",
    "about",
    "contact",
)


def rel_prefix(depth: int) -> str:
    return "./" if depth == 0 else "../" * depth


def rel_target(from_parts: list[str], to_parts: list[str]) -> str:
    from_dir = "/".join(from_parts) if from_parts else "."
    to_dir = "/".join(to_parts) if to_parts else "."
    rel = os.path.relpath(to_dir, from_dir)
    if rel == ".":
        return "./"
    return rel.rstrip("/") + "/"


def canonical_for(base_url: str, parts: list[str]) -> str:
    clean = base_url.rstrip("/")
    if not parts:
        return f"{clean}/"
    return f"{clean}/{'/'.join(parts)}/"


def write_text(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def render_workbench_html(default_tab: str = "zod") -> str:
    return f"""  <section id="schemaWorkbench" class="card" data-default-tab="{html.escape(default_tab)}" aria-label="Interactive JSON/YAML Schema, TypeScript, Zod, Pydantic and TOON Studio">
    <div class="toolbar-row">
      <div class="btn-group" role="group" aria-label="Sample Presets">
        <span class="muted-small">Presets:</span>
        <button id="sampleWebhookBtn" class="btn btn-sm" type="button">Invoice Webhook JSON</button>
        <button id="sampleMcpBatchBtn" class="btn btn-sm" type="button">MCP Batch Array (TOON)</button>
        <button id="sampleYamlBtn" class="btn btn-sm" type="button">Service Config YAML</button>
      </div>
      <div class="btn-group">
        <span id="detectedFormatBadge" class="pill">Detected: JSON</span>
        <label class="file-label">Load Local File <input id="payloadFileInput" type="file" accept=".json,.yaml,.yml,.txt"></label>
      </div>
    </div>

    <div class="options-bar">
      <label>Root Type: <input id="rootNameInput" class="text-input" type="text" value="InvoiceWebhook" aria-label="Root Type Name"></label>
      <label><input id="strictObjectsCheckbox" type="checkbox" checked> Strict Objects (<code>.strict()</code> / <code>extra="forbid"</code>)</label>
      <label><input id="detectFormatsCheckbox" type="checkbox" checked> Format Inference (email, uuid, url, datetime)</label>
      <label><input id="useDefsCheckbox" type="checkbox" checked> Draft-2020-12 <code>$defs</code></label>
      <label><input id="nullableOptionalCheckbox" type="checkbox" checked> Nullable → Optional</label>
    </div>

    <div class="workbench-grid">
      <div class="editor-pane">
        <div class="editor-header">
          <label class="editor-label" for="payloadInput">Input Payload (JSON or Subset-YAML)</label>
          <div class="btn-group">
            <button id="convertNowBtn" class="btn btn-primary btn-sm" type="button">Convert &amp; Analyze</button>
            <button id="prettyJsonBtn" class="btn btn-sm" type="button">Normalize JSON</button>
            <button id="clearInputBtn" class="btn btn-sm" type="button">Clear</button>
          </div>
        </div>
        <textarea id="payloadInput" class="code-textarea" spellcheck="false" placeholder="Paste any JSON object/array or subset-YAML payload..."></textarea>
      </div>

      <div class="editor-pane">
        <div class="editor-header">
          <span id="outputPaneLabel" class="editor-label">Generated Output · Zod Schema (schema.zod.ts)</span>
          <div class="btn-group">
            <button id="copyOutputBtn" class="btn btn-sm" type="button">Copy Output</button>
            <button id="downloadOutputBtn" class="btn btn-primary btn-sm" type="button">Download File</button>
          </div>
        </div>
        <div class="btn-group" role="tablist" aria-label="Output Code Targets">
          <button id="tabZodBtn" class="btn btn-sm active" type="button">Zod</button>
          <button id="tabTsBtn" class="btn btn-sm" type="button">TypeScript</button>
          <button id="tabJsonSchemaBtn" class="btn btn-sm" type="button">JSON Schema 2020-12</button>
          <button id="tabPydanticBtn" class="btn btn-sm" type="button">Pydantic v2</button>
          <button id="tabToonBtn" class="btn btn-sm" type="button">TOON Preview</button>
        </div>
        <textarea id="outputCodeArea" class="code-textarea output-area" readonly spellcheck="false" aria-label="Generated Schema or TOON Output"></textarea>
      </div>
    </div>

    <div id="studioErrorAlert" class="error-alert hidden" role="alert"></div>
  </section>

  <section class="card" aria-label="Payload Size, Structural Token & LLM Context Cost Estimator">
    <div class="toolbar-row">
      <div>
        <h2 class="pane-title">Real-Time Payload Size, Structural Token &amp; LLM Context Cost Estimator</h2>
        <p class="muted-small">100% browser-local byte, token, JSON structural overhead, and TOON (Token-Oriented Object Notation) savings analysis.</p>
      </div>
      <span class="pill pill-success">Zero-Upload · Deterministic Estimator</span>
    </div>

    <div class="kpi-grid">
      <div class="kpi-box">
        <div class="kpi-label">Pretty JSON Payload Size</div>
        <div id="kpiBytesValue" class="kpi-value">0 B</div>
        <div id="kpiBytesSub" class="kpi-sub">Minified: 0 B · TOON: 0 B</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">Estimated Prompt Tokens</div>
        <div id="kpiTokensValue" class="kpi-value kpi-info">0</div>
        <div id="kpiTokensSub" class="kpi-sub">Minified: 0 · TOON: 0 tokens</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">TOON Token Savings</div>
        <div id="kpiSavingsValue" class="kpi-value kpi-success">0%</div>
        <div id="kpiSavingsSub" class="kpi-sub">vs Minified JSON: 0%</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">JSON Structural Overhead</div>
        <div id="kpiStructValue" class="kpi-value kpi-accent">0%</div>
        <div id="kpiStructSub" class="kpi-sub">0 keys · depth 0 · 0 values</div>
      </div>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>LLM Model (Input Rate / 1M Tokens)</th>
            <th>Pretty JSON / 10K Calls</th>
            <th>Minified JSON / 10K Calls</th>
            <th>TOON Compact / 10K Calls</th>
            <th>TOON Savings / 10K Calls</th>
          </tr>
        </thead>
        <tbody id="costTableBody"></tbody>
      </table>
    </div>
  </section>"""


def render_result_compare_strip() -> str:
    return """  <aside class="dp-compare-strip" aria-label="Free Schema and Token Studio vs Production MCP and Guardian Kits">
    <div class="dp-compare-head">
      <span class="dp-compare-kicker">Free Browser Converter vs. Production MCP, OpenAPI &amp; FinOps Toolkits</span>
      <span class="dp-compare-anchor">One-time purchase · Zero recurring SaaS · All-Access Bundle $99 Solo / $149 Agency</span>
    </div>
    <div class="dp-compare-grid">
      <div class="dp-compare-col">
        <h3>Free Browser Studio ($0 · Right Here)</h3>
        <p>Single-payload JSON/YAML to Draft-2020-12 JSON Schema, TypeScript, Zod, Pydantic v2, and TOON token savings estimator strictly offline (<code>connect-src 'none'</code>).</p>
      </div>
      <div class="dp-compare-col dp-compare-col-pro">
        <h3>MCP Starter Kit ($29 / $49) &amp; Guardian Pro ($29 / $59)</h3>
        <p>Zero-dependency Python &amp; TypeScript JSON-RPC 2.0 MCP server templates with SSRF DNS pinning, VS Code OpenAPI breaking-change diagnostics, and printable CFO FinOps dossiers.</p>
      </div>
    </div>
    <div class="dp-compare-actions">
      <a class="dp-compare-btn dp-compare-btn-primary" href="https://allengoldon.github.io/previews/ai-finops-cfo-sla-dossier.html" target="_blank" rel="noopener noreferrer">Preview Printable FinOps CFO Dossier</a>
      <a class="dp-compare-btn" href="https://havsoul.gumroad.com/l/mcp-production-starter-kit" target="_blank" rel="sponsored noopener noreferrer">MCP Starter Kit ($29 / $49)</a>
      <a class="dp-compare-btn" href="https://havsoul.gumroad.com/l/devpulse-mcp-openapi-guardian-pro" target="_blank" rel="sponsored noopener noreferrer">Guardian Pro ($29 / $59)</a>
      <a class="dp-compare-btn" href="https://havsoul.gumroad.com/l/devpulse-all-access-bundle" target="_blank" rel="sponsored noopener noreferrer">All-Access Bundle ($99 / $149)</a>
    </div>
    <div class="dp-compare-guides">
      <strong>Interactive Sandboxes &amp; Engineering Playbooks:</strong>
      <a href="https://allengoldon.github.io/guides/mcp-server-ssrf-dns-pinning-production-guide.html" target="_blank" rel="noopener noreferrer">MCP SSRF &amp; DNS Pinning Guide</a> ·
      <a href="https://allengoldon.github.io/guides/openapi-breaking-change-ci-pr-gate-guide.html" target="_blank" rel="noopener noreferrer">OpenAPI CI PR Gate Guide</a> ·
      <a href="https://allengoldon.github.io/guides/llm-api-pricing-finops-prompt-caching-cfo-guide.html" target="_blank" rel="noopener noreferrer">LLM FinOps &amp; Caching CFO Guide</a> ·
      <a href="https://allengoldon.github.io/demos/devsecops-dockerfile-kev-sandbox.html" target="_blank" rel="noopener noreferrer">Dockerfile &amp; KEV Sandbox</a> ·
      <a href="https://allengoldon.github.io/demos/local-csv-invoice-auditor-sandbox.html" target="_blank" rel="noopener noreferrer">CSV Auditor Sandbox</a> ·
      <a href="https://allengoldon.github.io/guides/index.html" target="_blank" rel="noopener noreferrer">All 8 Playbooks →</a>
    </div>
  </aside>"""


def render_ctas_section(products: list[dict[str, Any]]) -> str:
    cards: list[str] = []
    for item in products:
        extra = ""
        if item.get("secondary_url"):
            sec_label = item.get("secondary_label") or "Hosted MCP URL →"
            extra += f'<a class="btn btn-sm" href="{html.escape(item["secondary_url"])}" target="_blank" rel="{html.escape(item["rel"])}">{html.escape(sec_label)}</a>'
        if item.get("github_url"):
            extra += f'<a class="btn btn-sm" href="{html.escape(item["github_url"])}" target="_blank" rel="noopener noreferrer">GitHub Source →</a>'
        cards.append(
            f"""      <article class="cta-card">
        <div>
          <span class="pill">{html.escape(item["badge"])}</span>
          <h3>{html.escape(item["title"])}</h3>
          <p>{html.escape(item["description"])}</p>
        </div>
        <div class="btn-group">
          <a class="btn btn-primary btn-sm" href="{html.escape(item["url"])}" target="_blank" rel="{html.escape(item["rel"])}">{html.escape(item["cta_label"])}</a>
          {extra}
        </div>
      </article>"""
        )
    return (
        '  <section aria-label="Next-Step Tools, MCP Kits and Automation Ecosystem">\n'
        '    <h2 class="section-heading">Pair Your Schemas with Diffing, MCP Configs &amp; Production Toolkits</h2>\n'
        '    <div class="grid-4">\n'
        + "\n".join(cards)
        + "\n    </div>\n  </section>"
    )


def render_feature_matrix() -> str:
    return """  <section class="card" aria-label="Supported Schema Inference and Format Capabilities">
    <h2 class="pane-title">Deterministic Type Inference, Format Mapping &amp; TOON Compression</h2>
    <p class="muted-small">All AST merging, dependency ordering, and token calculations execute inside your browser tab.</p>
    <div class="table-wrap mt-sm">
      <table class="data-table">
        <thead>
          <tr>
            <th>Detected Signal</th>
            <th>JSON Schema 2020-12</th>
            <th>TypeScript</th>
            <th>Zod</th>
            <th>Pydantic v2</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>UUID / Email / URL</td>
            <td><code>"format": "uuid" | "email" | "uri"</code></td>
            <td><code>string</code> + format JSDoc</td>
            <td><code>.uuid()</code> / <code>.email()</code> / <code>.url()</code></td>
            <td><code>UUID</code> / <code>EmailStr</code> / <code>AnyUrl</code></td>
          </tr>
          <tr>
            <td>ISO Date / DateTime</td>
            <td><code>"format": "date" | "date-time"</code></td>
            <td><code>string</code> + format JSDoc</td>
            <td><code>.date()</code> / <code>.datetime({ offset: true })</code></td>
            <td><code>date</code> / <code>datetime</code></td>
          </tr>
          <tr>
            <td>Integer vs Float</td>
            <td><code>"type": "integer"</code> vs <code>"number"</code></td>
            <td><code>number</code></td>
            <td><code>z.number().int()</code> vs <code>z.number()</code></td>
            <td><code>int</code> vs <code>float</code></td>
          </tr>
          <tr>
            <td>Heterogeneous Array Items</td>
            <td>Merged object keys + <code>required[]</code></td>
            <td>Optional <code>?</code> &amp; <code>| null</code></td>
            <td><code>.nullable().optional()</code></td>
            <td><code>T | None = None</code></td>
          </tr>
          <tr>
            <td>Strict Object Mode</td>
            <td><code>"additionalProperties": false</code></td>
            <td>Explicit interface properties</td>
            <td><code>z.object({...}).strict()</code></td>
            <td><code>ConfigDict(extra="forbid")</code></td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>"""


def render_sister_sites_section(sisters: list[dict[str, Any]]) -> str:
    cards: list[str] = []
    for site in sisters:
        cards.append(
            f"""      <article class="card">
        <span class="pill">Zero-Upload Suite</span>
        <h3>{html.escape(site["name"])}</h3>
        <p>{html.escape(site["summary"])}</p>
        <a class="btn btn-sm" href="{html.escape(site["url"])}" target="_blank" rel="noopener noreferrer">Open Suite →</a>
      </article>"""
        )
    return (
        '  <section aria-label="DevPulse Zero-Upload Web Suites">\n'
        '    <h2 class="section-heading">Sister Free Zero-Upload Browser Suites by DevPulse Labs</h2>\n'
        '    <div class="grid-3">\n'
        + "\n".join(cards)
        + "\n    </div>\n  </section>"
    )


def render_shell(
    *,
    cfg: dict[str, Any],
    current_parts: list[str],
    body_attr: str,
    title: str,
    description: str,
    canonical_url: str,
    json_ld_blocks: list[dict[str, Any]],
    body_html: str,
) -> str:
    site = cfg["site"]
    depth = len(current_parts)
    root_rel = rel_prefix(depth)

    home_href = rel_target(current_parts, [])
    ts_zod_href = rel_target(current_parts, ["tools", "json-to-typescript-zod"])
    py_schema_href = rel_target(current_parts, ["tools", "json-to-pydantic-schema"])
    toon_href = rel_target(current_parts, ["tools", "json-toon-token-estimator"])
    about_href = rel_target(current_parts, ["about"])
    privacy_href = rel_target(current_parts, ["privacy"])
    contact_href = rel_target(current_parts, ["contact"])

    def active_cls(target: list[str]) -> str:
        return ' class="active"' if current_parts == target else ""

    ld_tags = "\n".join(
        f'  <script type="application/ld+json">{json.dumps(block, ensure_ascii=False)}</script>'
        for block in json_ld_blocks
    )

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="{html.escape(site['csp'])}">
  <title>{html.escape(title)}</title>
  <meta name="description" content="{html.escape(description)}">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="{html.escape(canonical_url)}">
  <link rel="icon" type="image/svg+xml" href="{root_rel}assets/icon.svg">
  <link rel="manifest" href="{root_rel}manifest.webmanifest">
  <link rel="stylesheet" href="{root_rel}assets/styles.css">
{ld_tags}
</head>
<body data-tool-page="{html.escape(body_attr)}">
  <header class="topbar">
    <div class="container topbar-inner">
      <a href="{html.escape(home_href)}" class="brand">
        <img src="{root_rel}assets/icon.svg" alt="DevPulse JSON Schema &amp; Zod Studio icon">
        <span>{html.escape(site['short_name'])}</span>
        <span class="brand-badge">connect-src 'none'</span>
      </a>
      <nav class="nav-links" aria-label="Primary Navigation">
        <a href="{html.escape(home_href)}"{active_cls([])}>Schema Studio</a>
        <a href="{html.escape(ts_zod_href)}"{active_cls(["tools", "json-to-typescript-zod"])}>TypeScript &amp; Zod</a>
        <a href="{html.escape(py_schema_href)}"{active_cls(["tools", "json-to-pydantic-schema"])}>Pydantic v2 &amp; JSON Schema</a>
        <a href="{html.escape(toon_href)}"{active_cls(["tools", "json-toon-token-estimator"])}>Token &amp; TOON Studio</a>
        <a href="{html.escape(about_href)}"{active_cls(["about"])}>About</a>
        <a href="{html.escape(privacy_href)}"{active_cls(["privacy"])}>Privacy</a>
        <a href="{html.escape(contact_href)}"{active_cls(["contact"])}>Contact</a>
        <button id="themeToggleBtn" class="btn btn-sm" type="button">Dark Theme</button>
      </nav>
    </div>
  </header>

  <main class="container">
{body_html}
    <section class="dp-wl-banner" aria-label="White-Label Deliverable Preview and Upgrade">
      <span class="dp-wl-kicker">Live Printable Engineering Previews</span>
      <h2 class="dp-wl-title">Ship Verified Schemas, MCP Servers &amp; FinOps Budgets Without SaaS Lock-In</h2>
      <p class="dp-wl-desc">Preview real white-label CFO FinOps &amp; DevSecOps deliverables generated by our offline Python kits, or enforce automated OpenAPI/headers/llms.txt checks via GitHub Marketplace.</p>
      <div class="dp-wl-actions">
        <a class="dp-wl-btn dp-wl-btn-primary" href="https://allengoldon.github.io/previews/ai-finops-cfo-sla-dossier.html" target="_blank" rel="noopener noreferrer">Preview Live FinOps CFO Dossier</a>
        <a class="dp-wl-btn" href="https://havsoul.gumroad.com/l/mcp-production-starter-kit" target="_blank" rel="noopener noreferrer">MCP Production Starter Kit ($29 / $49)</a>
        <a class="dp-wl-btn" href="https://allengoldon.github.io/guides/mcp-server-ssrf-dns-pinning-production-guide.html" target="_blank" rel="noopener noreferrer">MCP SSRF Production Guide</a>
        <a class="dp-wl-btn" href="https://allengoldon.github.io/demos/devsecops-dockerfile-kev-sandbox.html" target="_blank" rel="noopener noreferrer">Dockerfile &amp; KEV Sandbox</a>
        <a class="dp-wl-btn" href="https://github.com/marketplace/actions/devpulse-ai-ready-pr-gate" target="_blank" rel="noopener noreferrer">GitHub Marketplace PR Gate (Free)</a>
        <a class="dp-wl-btn" href="https://allengoldon.github.io/guides/index.html" target="_blank" rel="noopener noreferrer">All 8 Playbooks</a>
        <a class="dp-wl-btn" href="https://havsoul.gumroad.com/l/devpulse-all-access-bundle" target="_blank" rel="noopener noreferrer">All-Access Bundle ($99 / $149)</a>
      </div>
    </section>
  </main>

  <footer class="footer">
    <div class="container footer-inner">
      <span>Built by <strong>{html.escape(site['author'])}</strong> · Strict CSP <code>default-src 'none'; connect-src 'none'</code> · Zero uploads, zero tracking.</span>
      <div class="btn-group">
        <a href="{html.escape(privacy_href)}">Zero-Upload Privacy</a>
        <a href="https://allengoldon.github.io/openapi-diff-studio/" target="_blank" rel="noopener noreferrer">OpenAPI Diff Studio</a>
        <a href="https://allengoldon.github.io/mcp-config-studio/" target="_blank" rel="noopener noreferrer">MCP Config Studio</a>
        <a href="https://havsoul.gumroad.com/l/mcp-production-starter-kit" target="_blank" rel="sponsored noopener noreferrer">MCP Starter Kit ($29/$49)</a>
        <a href="https://havsoul.gumroad.com/l/devpulse-all-access-bundle" target="_blank" rel="sponsored noopener noreferrer">All-Access Bundle ($99/$149)</a>
      </div>
    </div>
  </footer>

  <div id="toastMsg" class="toast hidden" role="status" aria-live="polite"></div>
  <script src="{root_rel}assets/schema-engine.js" defer></script>
  <script src="{root_rel}assets/app.js" defer></script>
</body>
</html>
"""


def build_home_body(cfg: dict[str, Any]) -> str:
    return "\n".join(
        [
            """  <section class="hero">
    <h1>JSON &amp; YAML to JSON Schema, TypeScript, Zod, Pydantic v2 &amp; LLM Token Studio</h1>
    <p>Paste any JSON or subset-YAML payload to infer Draft-2020-12 JSON Schema, strict TypeScript interfaces, Zod validators, and Python Pydantic v2 models — while inspecting real-time payload size, LLM prompt token cost, and TOON compactness savings in your browser.</p>
    <div class="privacy-banner">
      <span><strong>Zero-Upload Guarantee:</strong> Enforced by <code>default-src 'none'; connect-src 'none'</code>. Proprietary API payloads and schemas never leave your device.</span>
      <div class="btn-group">
        <a class="btn btn-sm" href="https://allengoldon.github.io/openapi-diff-studio/" target="_blank" rel="noopener noreferrer">Diff Two Schemas →</a>
        <a class="btn btn-primary btn-sm" href="https://havsoul.gumroad.com/l/mcp-production-starter-kit" target="_blank" rel="sponsored noopener noreferrer">Ship MCP Servers ($29/$49) →</a>
      </div>
    </div>
  </section>""",
            render_workbench_html("zod"),
            render_result_compare_strip(),
            render_ctas_section(cfg["featured_products"]),
            render_feature_matrix(),
            render_sister_sites_section(cfg["sister_sites"]),
        ]
    )


def build_tool_page_body(cfg: dict[str, Any], tool: dict[str, Any]) -> str:
    return "\n".join(
        [
            f"""  <section class="hero">
    <h1>{html.escape(tool['h1'])}</h1>
    <p>{html.escape(tool['intro'])}</p>
  </section>""",
            render_workbench_html(tool["default_tab"]),
            render_result_compare_strip(),
            render_ctas_section(cfg["featured_products"]),
            render_feature_matrix(),
        ]
    )


def build_info_pages(cfg: dict[str, Any]) -> dict[str, dict[str, str]]:
    site = cfg["site"]
    return {
        "about": {
            "title": f"About — {site['name']}",
            "description": "Architecture of DevPulse JSON Schema, Zod & Pydantic Studio: local-first JSON/YAML type inference, Draft-2020-12 JSON Schema, TOON encoding, and LLM token cost modeling.",
            "body": "\n".join(
                [
                    """  <section class="hero">
    <h1>About DevPulse JSON Schema, Zod &amp; Pydantic Studio</h1>
    <p>Built by DevPulse Labs for TypeScript, Python, and AI agent engineers who want instant schema generation and token budgeting without leaking sensitive JSON payloads to cloud playgrounds.</p>
  </section>
  <section class="grid-3">
    <article class="card">
      <h2 class="pane-title">1. Multi-Target Deterministic AST</h2>
      <p class="muted-small">Parses JSON and subset-YAML, merges heterogeneous object arrays into optional/nullable fields, detects string formats (UUID, email, URI, ISO dates, IPv4), and emits dependency-ordered TypeScript, Zod, Pydantic v2, and Draft-2020-12 schemas.</p>
    </article>
    <article class="card">
      <h2 class="pane-title">2. Token &amp; TOON Context Budgeting</h2>
      <p class="muted-small">Measures UTF-8 byte counts, structural JSON punctuation overhead, GPT/Claude/Gemini/DeepSeek input costs, and live TOON (Token-Oriented Object Notation) tabular compression savings.</p>
    </article>
    <article class="card">
      <h2 class="pane-title">3. End-to-End DevPulse Workflow</h2>
      <p class="muted-small">Generate schemas here, compare API drift with <a href="https://allengoldon.github.io/openapi-diff-studio/" target="_blank" rel="noopener noreferrer">OpenAPI Diff Studio</a>, wire clients in <a href="https://allengoldon.github.io/mcp-config-studio/" target="_blank" rel="noopener noreferrer">MCP Config Studio</a>, or ship with our <a href="https://havsoul.gumroad.com/l/mcp-production-starter-kit" target="_blank" rel="sponsored noopener noreferrer">MCP Production Starter Kit ($29/$49)</a>.</p>
    </article>
  </section>""",
                    render_ctas_section(cfg["featured_products"]),
                ]
            ),
        },
        "privacy": {
            "title": f"Zero-Upload Privacy Policy — {site['name']}",
            "description": "Strict zero-upload, zero-telemetry privacy policy enforced by CSP default-src 'none' and connect-src 'none' on DevPulse JSON Schema, Zod & Pydantic Studio.",
            "body": """  <section class="hero">
    <h1>Zero-Upload Privacy Policy</h1>
    <p>Every JSON payload, YAML config, generated schema, and token calculation stays 100% inside your browser tab.</p>
  </section>
  <section class="card">
    <h2 class="pane-title">Technical Guarantees</h2>
    <ul>
      <li><strong>Strict Content Security Policy:</strong> <code>default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; manifest-src 'self'; connect-src 'none'; base-uri 'self'; form-action 'self'</code>.</li>
      <li><strong>Zero Outbound Connections:</strong> No <code>fetch()</code>, <code>XMLHttpRequest</code>, <code>navigator.sendBeacon()</code>, or WebSocket calls exist anywhere in the codebase.</li>
      <li><strong>Theme-Only Local Storage:</strong> Only your Light/Dark theme selection is persisted in <code>localStorage</code>; pasted payloads are never stored or transmitted.</li>
      <li><strong>Auditable Open Source:</strong> Inspect the complete source code on <a href="https://github.com/allengoldon/json-schema-zod-studio" target="_blank" rel="noopener noreferrer">GitHub</a>.</li>
    </ul>
  </section>""",
        },
        "contact": {
            "title": f"Contact & Commercial Licensing — {site['name']}",
            "description": "Report issues on GitHub, grab the MCP Production Starter Kit ($29/$49), monitor APIs 24/7 on Apify, or license the DevPulse All-Access Bundle ($99/$149).",
            "body": "\n".join(
                [
                    """  <section class="hero">
    <h1>Contact, Support &amp; Production Kits</h1>
    <p>Need production MCP server templates, automated OpenAPI breaking-change monitoring, or all-access B2B source licensing?</p>
  </section>
  <section class="card">
    <h2 class="pane-title">Direct Channels</h2>
    <ul>
      <li><strong>GitHub Issues &amp; PRs:</strong> <a href="https://github.com/allengoldon/json-schema-zod-studio/issues" target="_blank" rel="noopener noreferrer">allengoldon/json-schema-zod-studio Issues</a></li>
      <li><strong>MCP Production Starter Kit ($29/$49):</strong> <a href="https://havsoul.gumroad.com/l/mcp-production-starter-kit" target="_blank" rel="sponsored noopener noreferrer">Production JSON-RPC 2.0 MCP Server Kit</a></li>
      <li><strong>Apify Flagship #1 Cloud &amp; MCP:</strong> <a href="https://apify.com/devpulse_labs/api-changelog-breaking-monitor" target="_blank" rel="sponsored noopener noreferrer">api-changelog-breaking-monitor</a></li>
      <li><strong>DevPulse All-Access B2B &amp; MCP Bundle ($99/$149):</strong> <a href="https://havsoul.gumroad.com/l/devpulse-all-access-bundle" target="_blank" rel="sponsored noopener noreferrer">DevPulse All-Access Bundle</a></li>
    </ul>
  </section>""",
                    render_ctas_section(cfg["featured_products"]),
                ]
            ),
        },
    }


def build_site(project_root: Path = PROJECT_ROOT) -> dict[str, Any]:
    cfg = json.loads((project_root / "config" / "site_config.json").read_text(encoding="utf-8"))
    site = cfg["site"]
    base_url = site["base_url"].rstrip("/")

    dist = project_root / "dist"
    if dist.exists():
        shutil.rmtree(dist)
    dist.mkdir(parents=True, exist_ok=True)

    (dist / "assets").mkdir(parents=True, exist_ok=True)
    write_text(dist / ".nojekyll", "")
    shutil.copy2(project_root / "src" / "css" / "styles.css", dist / "assets" / "styles.css")
    shutil.copy2(project_root / "src" / "js" / "schema-engine.js", dist / "assets" / "schema-engine.js")
    shutil.copy2(project_root / "src" / "js" / "app.js", dist / "assets" / "app.js")
    shutil.copy2(project_root / "src" / "assets" / "icon.svg", dist / "assets" / "icon.svg")

    headers_txt = (
        "/*\n"
        f"  Content-Security-Policy: {site['csp']}\n"
        "  X-Content-Type-Options: nosniff\n"
        "  Referrer-Policy: no-referrer\n"
        "  Permissions-Policy: camera=(), microphone=(), geolocation=()\n"
    )
    write_text(dist / "_headers", headers_txt)

    manifest_obj = {
        "name": site["name"],
        "short_name": site["short_name"],
        "description": site["tagline"],
        "start_url": "./",
        "display": "standalone",
        "background_color": "#f8fafc",
        "theme_color": "#0f766e",
        "icons": [
            {
                "src": "assets/icon.svg",
                "sizes": "any",
                "type": "image/svg+xml",
                "purpose": "any",
            }
        ],
    }
    write_text(dist / "manifest.webmanifest", json.dumps(manifest_obj, indent=2) + "\n")

    sitemap_urls: list[str] = []

    home_canonical = canonical_for(base_url, [])
    home_ld = [
        {
            "@context": "https://schema.org",
            "@type": "SoftwareApplication",
            "name": site["name"],
            "url": home_canonical,
            "applicationCategory": "DeveloperApplication",
            "operatingSystem": "Any",
            "description": site["tagline"],
            "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"},
            "publisher": {"@type": "Organization", "name": site["author"]},
        },
        {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            "mainEntity": [
                {
                    "@type": "Question",
                    "name": "Does DevPulse JSON Schema, Zod & Pydantic Studio upload pasted JSON or YAML payloads?",
                    "acceptedAnswer": {
                        "@type": "Answer",
                        "text": "No. Strict Content-Security-Policy default-src 'none'; connect-src 'none' guarantees every schema inference, format detection, and LLM token cost calculation stays inside local browser memory.",
                    },
                },
                {
                    "@type": "Question",
                    "name": "What is TOON compactness and how much prompt token spend can it save?",
                    "acceptedAnswer": {
                        "@type": "Answer",
                        "text": "TOON (Token-Oriented Object Notation) removes repeated JSON keys across homogeneous arrays, typically cutting prompt token counts by 30% to 55% on batched tool outputs and MCP payloads.",
                    },
                },
            ],
        },
    ]
    write_text(
        dist / "index.html",
        render_shell(
            cfg=cfg,
            current_parts=[],
            body_attr="home",
            title=f"{site['name']} — JSON/YAML to JSON Schema, TypeScript, Zod, Pydantic & TOON",
            description=site["tagline"],
            canonical_url=home_canonical,
            json_ld_blocks=home_ld,
            body_html=build_home_body(cfg),
        ),
    )
    sitemap_urls.append(home_canonical)

    for tool in cfg["tools"]:
        parts = ["tools", tool["slug"]]
        canon = canonical_for(base_url, parts)
        tool_ld = [
            {
                "@context": "https://schema.org",
                "@type": "SoftwareApplication",
                "name": tool["seo_title"],
                "url": canon,
                "applicationCategory": "DeveloperApplication",
                "operatingSystem": "Any",
                "description": tool["description"],
                "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"},
            },
            {
                "@context": "https://schema.org",
                "@type": "FAQPage",
                "mainEntity": [
                    {
                        "@type": "Question",
                        "name": f"Does {tool['nav_label']} work offline without sending proprietary payloads?",
                        "acceptedAnswer": {
                            "@type": "Answer",
                            "text": "Yes. All JSON/YAML parsing, AST merging, and token cost estimation run strictly in your local browser tab under connect-src 'none'.",
                        },
                    },
                    {
                        "@type": "Question",
                        "name": "How can I enforce schema breaking-change gates and MCP guardrails in CI?",
                        "acceptedAnswer": {
                            "@type": "Answer",
                            "text": "Pair this studio with our free DevPulse AI-Ready PR Gate on GitHub Marketplace, the MCP Production Starter Kit ($29/$49), or DevPulse Guardian Pro ($29/$59).",
                        },
                    },
                ],
            },
        ]
        write_text(
            dist / "tools" / tool["slug"] / "index.html",
            render_shell(
                cfg=cfg,
                current_parts=parts,
                body_attr=tool["tab_id"],
                title=f"{tool['seo_title']} — {site['short_name']}",
                description=tool["description"],
                canonical_url=canon,
                json_ld_blocks=tool_ld,
                body_html=build_tool_page_body(cfg, tool),
            ),
        )
        sitemap_urls.append(canon)

    info_pages = build_info_pages(cfg)
    for slug, pdata in info_pages.items():
        parts = [slug]
        canon = canonical_for(base_url, parts)
        info_ld = [
            {
                "@context": "https://schema.org",
                "@type": "WebPage",
                "name": pdata["title"],
                "url": canon,
                "description": pdata["description"],
            }
        ]
        write_text(
            dist / slug / "index.html",
            render_shell(
                cfg=cfg,
                current_parts=parts,
                body_attr="info",
                title=pdata["title"],
                description=pdata["description"],
                canonical_url=canon,
                json_ld_blocks=info_ld,
                body_html=pdata["body"],
            ),
        )
        sitemap_urls.append(canon)

    not_found_body = """  <section class="hero">
    <h1>404 — Page Not Found</h1>
    <p>The requested JSON Schema &amp; Zod Studio route does not exist. Jump back to one of our zero-upload converters below.</p>
    <div class="btn-group">
      <a class="btn btn-primary" href="./">Return to Schema Studio</a>
      <a class="btn" href="tools/json-to-typescript-zod/">TypeScript &amp; Zod</a>
      <a class="btn" href="tools/json-to-pydantic-schema/">Pydantic v2 &amp; JSON Schema</a>
      <a class="btn" href="tools/json-toon-token-estimator/">Token &amp; TOON Studio</a>
    </div>
  </section>"""
    write_text(
        dist / "404.html",
        render_shell(
            cfg=cfg,
            current_parts=[],
            body_attr="404",
            title=f"Page Not Found — {site['name']}",
            description="Page not found on DevPulse JSON Schema, Zod & Pydantic Studio. Return to our zero-upload JSON/YAML converter and LLM token estimator.",
            canonical_url=home_canonical,
            json_ld_blocks=[],
            body_html=not_found_body,
        ),
    )

    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    sitemap_entries = "\n".join(
        f"  <url><loc>{html.escape(u)}</loc><lastmod>{today}</lastmod></url>" for u in sitemap_urls
    )
    write_text(
        dist / "sitemap.xml",
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        f"{sitemap_entries}\n"
        "</urlset>\n",
    )

    robots_content = (
        f"# {site['name']} — AI Search & Crawler Policy\n"
        f"# LLMs index: {base_url}/llms.txt\n\n"
        "User-agent: *\nAllow: /\n\n"
        "User-agent: OAI-SearchBot\nAllow: /\n\n"
        "User-agent: ChatGPT-User\nAllow: /\n\n"
        "User-agent: PerplexityBot\nAllow: /\n\n"
        "User-agent: Claude-SearchBot\nAllow: /\n\n"
        "User-agent: Claude-Web\nAllow: /\n\n"
        "User-agent: Google-Extended\nAllow: /\n\n"
        "User-agent: GPTBot\nAllow: /\n\n"
        "User-agent: ClaudeBot\nAllow: /\n\n"
        f"Sitemap: {base_url}/sitemap.xml\n"
    )
    write_text(dist / "robots.txt", robots_content)

    llms_content = (
        f"# {site['name']}\n\n"
        f"> {site['tagline']}. 100% browser-local execution with strict default-src 'none'; connect-src 'none' CSP.\n\n"
        "## Interactive Zero-Upload Tools\n\n"
        f"- [JSON & YAML to TypeScript & Zod Generator]({base_url}/tools/json-to-typescript-zod/): Convert JSON or subset-YAML payloads into nested TypeScript interfaces and strict Zod schemas with z.infer types.\n"
        f"- [JSON & YAML to Pydantic v2 & JSON Schema 2020-12]({base_url}/tools/json-to-pydantic-schema/): Generate dependency-ordered Python Pydantic v2 BaseModel classes and Draft-2020-12 JSON Schema ($defs, required, formats).\n"
        f"- [JSON Payload Size, LLM Token Cost & TOON Studio]({base_url}/tools/json-toon-token-estimator/): Measure UTF-8 size, JSON structural overhead, GPT/Claude/Gemini/DeepSeek token cost, and TOON compactness savings.\n\n"
        "## Interactive Sandboxes, Playbooks & White-Label Previews\n\n"
        "- [Live White-Label AI FinOps CFO & Provider SLA Dossier Preview](https://allengoldon.github.io/previews/ai-finops-cfo-sla-dossier.html): Interactive Print-to-PDF executive FinOps deliverable.\n"
        "- [DevSecOps Dockerfile & CISA KEV 4-Tier SLA Sandbox](https://allengoldon.github.io/demos/devsecops-dockerfile-kev-sandbox.html): Zero-upload Dockerfile supply-chain linter with SARIF 2.1.0 export.\n"
        "- [Local CSV & Invoice Auditor Sandbox](https://allengoldon.github.io/demos/local-csv-invoice-auditor-sandbox.html): Zero-upload browser CSV duplicate and formula-injection auditor.\n"
        "- [MCP Server SSRF & DNS Pinning Production Guide](https://allengoldon.github.io/guides/mcp-server-ssrf-dns-pinning-production-guide.html): Hardened Python 3.9+ MCP security playbook.\n"
        "- [OpenAPI Breaking-Change CI PR Gate Guide](https://allengoldon.github.io/guides/openapi-breaking-change-ci-pr-gate-guide.html): Automated schema drift defense guide.\n"
        "- [DevPulse Technical Playbooks Directory (8 Guides)](https://allengoldon.github.io/guides/index.html): Complete index of DevSecOps, FinOps, GEO, MCP, and E-Invoice engineering playbooks.\n\n"
        "## Related DevPulse Studios, 23 Live Apify MCPs & Commercial Kits\n\n"
        "- [DevPulse OpenAPI Diff Studio](https://allengoldon.github.io/openapi-diff-studio/): Zero-upload OpenAPI 3.x, Swagger 2.0, JSON Schema & Webhook breaking-change diff checker.\n"
        "- [DevPulse MCP Config Studio](https://allengoldon.github.io/mcp-config-studio/): Zero-upload MCP config generator & JSON validator for Claude Desktop, Cursor, Windsurf, VS Code & Cline.\n"
        "- [API Changelog & Breaking Monitor MCP (1 of 23 Live Apify MCPs)](https://apify.com/devpulse_labs/api-changelog-breaking-monitor): 24/7 OpenAPI/Swagger drift & changelog monitor with Hosted MCP.\n"
        "- [MCP Production Starter Kit ($29 Starter / $49 Pro)](https://havsoul.gumroad.com/l/mcp-production-starter-kit): Zero-dependency Python & TypeScript JSON-RPC 2.0 MCP server templates with strict schema validation & SSRF hardening.\n"
        "- [DevPulse MCP & OpenAPI Guardian Pro ($29 Solo / $59 Team)](https://havsoul.gumroad.com/l/devpulse-mcp-openapi-guardian-pro): VS Code / Cursor diagnostics for OpenAPI diffing, security headers & 24 MCP presets.\n"
        "- [DevPulse All-Access B2B & MCP Bundle ($99 Solo / $149 Agency)](https://havsoul.gumroad.com/l/devpulse-all-access-bundle): Complete source code for flagship kits + Unified Audit Runner + All-23 Apify MCP bridges.\n"
    )
    write_text(dist / "llms.txt", llms_content)

    file_hashes: dict[str, str] = {}
    for file_path in sorted(dist.rglob("*")):
        if file_path.is_file():
            rel = str(file_path.relative_to(dist)).replace("\\", "/")
            file_hashes[rel] = hashlib.sha256(file_path.read_bytes()).hexdigest()

    html_count = len(list(dist.rglob("*.html")))
    build_manifest = {
        "name": site["name"],
        "base_url": base_url,
        "built_at": datetime.now(timezone.utc).isoformat(),
        "page_count": html_count,
        "file_count": len(file_hashes),
        "files": file_hashes,
    }
    write_text(dist / "build-manifest.json", json.dumps(build_manifest, indent=2) + "\n")
    return build_manifest


def sync_dist_to_root(project_root: Path = PROJECT_ROOT) -> list[str]:
    dist = project_root / "dist"
    synced: list[str] = []
    for fname in SYNC_ROOT_FILES:
        src = dist / fname
        if src.is_file():
            shutil.copy2(src, project_root / fname)
            synced.append(fname)
    for dname in SYNC_ROOT_DIRS:
        src_dir = dist / dname
        dst_dir = project_root / dname
        if dst_dir.exists():
            shutil.rmtree(dst_dir)
        if src_dir.is_dir():
            shutil.copytree(src_dir, dst_dir)
            synced.append(dname)
    return synced


def main() -> int:
    info = build_site(PROJECT_ROOT)
    synced = sync_dist_to_root(PROJECT_ROOT)
    print(f"Built {info['page_count']} HTML pages ({info['file_count']} files); synced {len(synced)} entries to root.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
