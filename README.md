# DevPulse JSON Schema, Zod & Pydantic Studio

**100% Zero-Upload JSON & Subset-YAML Converter (JSON Schema Draft-2020-12, TypeScript, Zod, Pydantic v2) + LLM Token & TOON Compactness Studio (`connect-src 'none'`)**

- **Live Web App**: [https://allengoldon.github.io/json-schema-zod-studio/](https://allengoldon.github.io/json-schema-zod-studio/)
- **Privacy Guarantee**: Strict `default-src 'none'; connect-src 'none'` CSP — zero external CDNs, zero analytics, zero `innerHTML`, zero server uploads.

## Capabilities

1. **JSON & Subset-YAML Inference**: Parses JSON and subset-YAML payloads in browser memory, merges heterogeneous array items into optional/nullable fields, and infers `uuid`, `email`, `uri`, `date-time`, `date`, `ipv4`, `integer`, and `number`.
2. **4 Schema & Code Targets**:
   - **JSON Schema Draft-2020-12** (`$schema`, `$defs`, `$ref`, `required[]`, `additionalProperties`)
   - **TypeScript Interfaces** (nested `export interface` definitions with format comments & optional `?`)
   - **Zod Schemas** (bottom-up `z.object(...).strict()`, `.uuid()`, `.email()`, `.url()`, `.datetime()`, `z.infer<typeof ...>`)
   - **Pydantic v2 BaseModel** (bottom-up classes, `ConfigDict(extra="forbid")`, `Field(alias=...)` for hyphenated/reserved keys, `EmailStr`, `UUID`, `AnyUrl`, `datetime`)
3. **LLM Token Cost & TOON Compactness Studio**: Real-time UTF-8 payload byte counts, JSON structural overhead %, GPT/Claude/Gemini/DeepSeek input cost per 10K calls, and live **TOON (Token-Oriented Object Notation)** tabular preview & savings.

## DevPulse Ecosystem

- **Schema & API Diffing**: [DevPulse OpenAPI Diff Studio](https://allengoldon.github.io/openapi-diff-studio/)
- **MCP Client Configs**: [DevPulse MCP Config Studio](https://allengoldon.github.io/mcp-config-studio/)
- **24/7 Cloud & Hosted MCP**: [API Changelog & Breaking Monitor MCP](https://apify.com/devpulse_labs/api-changelog-breaking-monitor)
- **Production MCP Kit ($29/$49)**: [MCP Production Starter Kit](https://havsoul.gumroad.com/l/mcp-production-starter-kit)
- **All-Access Bundle ($99/$149)**: [DevPulse All-Access B2B & MCP Bundle](https://havsoul.gumroad.com/l/devpulse-all-access-bundle)

## Build & Test

```bash
python3 -B scripts/build_site.py
python3 -B -m unittest discover -s tests -v
```
