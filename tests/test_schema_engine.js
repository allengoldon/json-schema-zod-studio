(function () {
  "use strict";

  var Engine = typeof globalThis !== "undefined" && globalThis.JsonSchemaZodStudioEngine
    ? globalThis.JsonSchemaZodStudioEngine
    : require("../src/js/schema-engine.js");

  function assert(cond, msg) {
    if (!cond) {
      throw new Error("ASSERTION FAILED: " + msg);
    }
  }

  function assertIncludes(haystack, needle, msg) {
    if (String(haystack).indexOf(needle) < 0) {
      throw new Error("ASSERTION FAILED (" + msg + "): expected to find " + JSON.stringify(needle) + " in:\n" + haystack);
    }
  }

  // Test 1: JSON Webhook -> JSON Schema 2020-12 ($defs, formats, integer/number, nullable/optional)
  var t1 = Engine.convertAll(Engine.SAMPLE_PRESETS.webhook_order, {
    rootName: "InvoiceWebhook",
    strictObjects: true,
    detectFormats: true,
    useDefs: true,
    makeNullableOptional: true
  });
  assert(t1.inputFormat === "json", "t1 format should be json");
  var jsObj = JSON.parse(t1.outputs.json_schema);
  assert(jsObj.$schema === "https://json-schema.org/draft/2020-12/schema", "Draft 2020-12 schema URI");
  assert(jsObj.additionalProperties === false, "strict additionalProperties=false");
  assert(jsObj.properties.event_id.format === "uuid", "event_id should detect uuid format");
  assert(jsObj.properties.created_at.format === "date-time", "created_at should detect date-time");
  assert(jsObj.$defs && jsObj.$defs.Customer && jsObj.$defs.LineItem, "should emit $defs for nested models");
  assert(jsObj.$defs.Customer.properties.email.format === "email", "email format detected");
  assert(jsObj.$defs.Customer.properties.ip_address.format === "ipv4", "ipv4 format detected");
  assert(jsObj.$defs.Customer.properties.webhook_url.format === "uri", "uri format detected");
  assert(jsObj.$defs.LineItem.properties.qty.type === "integer", "qty should be integer");
  assert(jsObj.$defs.LineItem.properties.unit_price.type === "number", "unit_price float should be number");
  assert(jsObj.$defs.LineItem.required.indexOf("coupon") < 0, "nullable coupon should be optional");

  // Test 2: TypeScript & Zod generation
  assertIncludes(t1.outputs.typescript, "export interface InvoiceWebhook {", "TS root interface");
  assertIncludes(t1.outputs.typescript, "coupon?: string | null;", "TS optional nullable coupon");
  assertIncludes(t1.outputs.zod, 'import { z } from "zod";', "Zod import");
  assertIncludes(t1.outputs.zod, "z.string().uuid()", "Zod uuid");
  assertIncludes(t1.outputs.zod, "z.string().email()", "Zod email");
  assertIncludes(t1.outputs.zod, "z.string().url()", "Zod url");
  assertIncludes(t1.outputs.zod, "z.string().datetime({ offset: true })", "Zod datetime");
  assertIncludes(t1.outputs.zod, "}).strict();", "Zod strict mode");
  assertIncludes(t1.outputs.zod, "export type InvoiceWebhook = z.infer<typeof InvoiceWebhookSchema>;", "Zod infer type");
  // Dependency order: CustomerSchema & LineItemSchema must appear before InvoiceWebhookSchema
  assert(
    t1.outputs.zod.indexOf("export const CustomerSchema") < t1.outputs.zod.indexOf("export const InvoiceWebhookSchema"),
    "Zod bottom-up dependency order"
  );

  // Test 3: Subset YAML parsing + Pydantic v2 generation + reserved/hyphenated aliases
  var yamlWithTrickyKeys = [
    "# Service payload",
    "content-type: application/json",
    "class: tier-1",
    "owner_email: ops@example.com",
    "created_on: 2026-12-09",
    "tags: [alpha, beta]",
    "nested:",
    "  retries: 3",
    "  active: true"
  ].join("\n");
  var t3 = Engine.convertAll(yamlWithTrickyKeys, {
    rootName: "ServiceMeta",
    strictObjects: true,
    detectFormats: true
  });
  assert(t3.inputFormat === "yaml", "t3 format should be yaml");
  assertIncludes(t3.outputs.pydantic, "from datetime import date", "Pydantic date import");
  assertIncludes(t3.outputs.pydantic, "from pydantic import BaseModel, ConfigDict, EmailStr, Field", "Pydantic imports");
  assertIncludes(t3.outputs.pydantic, 'content_type: str = Field(alias="content-type")', "Pydantic hyphen alias");
  assertIncludes(t3.outputs.pydantic, 'class_: str = Field(alias="class")', "Pydantic keyword alias");
  assertIncludes(t3.outputs.pydantic, 'extra="forbid"', "Pydantic extra=forbid");
  assertIncludes(t3.outputs.pydantic, "populate_by_name=True", "Pydantic populate_by_name");
  assert(
    t3.outputs.pydantic.indexOf("class Nested(BaseModel):") < t3.outputs.pydantic.indexOf("class ServiceMeta(BaseModel):"),
    "Pydantic bottom-up class order"
  );

  // Test 4: Heterogeneous array item merging (missing keys become optional)
  var hetero = JSON.stringify({
    events: [
      { id: 1, name: "created" },
      { id: 2, name: "paid", discount_code: "SAVE10" }
    ]
  });
  var t4 = Engine.convertAll(hetero, { rootName: "EventBatch" });
  assertIncludes(t4.outputs.typescript, "discount_code?: string;", "Missing key in array element becomes optional in TS");
  assertIncludes(t4.outputs.zod, "discount_code: z.string().optional()", "Missing key in array element becomes optional in Zod");
  assertIncludes(t4.outputs.pydantic, "discount_code: str | None = None", "Missing key in array element becomes optional in Pydantic");

  // Test 5: TOON tabular compactness & token/cost estimator on MCP Batch Array
  var t5 = Engine.convertAll(Engine.SAMPLE_PRESETS.mcp_tool_batch, { rootName: "McpAuditResult" });
  assertIncludes(t5.outputs.toon, "targets[4]{domain,llms_txt,score,latency_ms,status}:", "TOON uniform array header");
  assertIncludes(t5.outputs.toon, "  docs.example.com,true,94,142,ok", "TOON tabular row");
  assert(t5.metrics.toonTokens < t5.metrics.prettyTokens, "TOON tokens should be smaller than pretty JSON tokens");
  assert(t5.metrics.toonBytes < t5.metrics.prettyBytes, "TOON bytes should be smaller than pretty JSON bytes");
  assert(t5.metrics.savingsVsPrettyPct > 15, "TOON should yield meaningful >15% token savings on uniform batch");
  assert(t5.metrics.modelCosts.length === 6, "6 frontier LLM models modeled");
  assert(t5.metrics.modelCosts[0].savings10kUsd > 0, "Positive 10K call savings");

  // Test 6: TOON escaping of special values & root array edge case
  var rootArrJson = JSON.stringify([
    { note: "hello, world", code: "007", flag: "true" },
    { note: "plain", code: "42", flag: "ok" }
  ]);
  var t6 = Engine.convertAll(rootArrJson, { rootName: "BatchRows" });
  assertIncludes(t6.outputs.toon, '[2]{note,code,flag}:', "TOON root array header");
  assertIncludes(t6.outputs.toon, '"hello, world","007","true"', "TOON quotes commas and numeric/bool lookalike strings");
  assertIncludes(t6.outputs.typescript, "export type BatchRows = BatchRow[];", "Root array TS alias");
  assertIncludes(t6.outputs.pydantic, "BatchRows = list[BatchRow]", "Root array Pydantic alias");

  // Test 7: YAML sample preset end-to-end
  var t7 = Engine.convertAll(Engine.SAMPLE_PRESETS.yaml_service_config, { rootName: "ServiceConfig" });
  assert(t7.inputFormat === "yaml", "YAML preset detected");
  assert(t7.parsedValue.replicas === 3 && t7.parsedValue.env_vars.length === 2, "YAML sequence & map parsed");

  print("ALL_JS_TESTS_PASSED=7");
})();
