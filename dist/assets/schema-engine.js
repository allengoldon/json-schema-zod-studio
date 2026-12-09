/*
 * DevPulse JSON Schema, Zod & Pydantic Studio — Core Inference, Codegen, TOON & Token Engine
 * 100% Pure Offline JavaScript (Browser + macOS jsc + Node.js compatible)
 * Zero external network calls, zero telemetry, zero dynamic eval.
 */
(function (root) {
  "use strict";

  var MODEL_RATES = [
    { id: "gpt-4o", name: "GPT-4o", provider: "OpenAI", inputPer1M: 2.50 },
    { id: "gpt-4o-mini", name: "GPT-4o mini", provider: "OpenAI", inputPer1M: 0.15 },
    { id: "claude-sonnet-4", name: "Claude Sonnet 4", provider: "Anthropic", inputPer1M: 3.00 },
    { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", provider: "Google", inputPer1M: 0.15 },
    { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", provider: "Google", inputPer1M: 1.25 },
    { id: "deepseek-v3", name: "DeepSeek V3", provider: "DeepSeek", inputPer1M: 0.27 }
  ];

  var PY_KEYWORDS = {
    "False": true, "None": true, "True": true, "and": true, "as": true, "assert": true,
    "async": true, "await": true, "break": true, "class": true, "continue": true,
    "def": true, "del": true, "elif": true, "else": true, "except": true, "finally": true,
    "for": true, "from": true, "global": true, "if": true, "import": true, "in": true,
    "is": true, "lambda": true, "nonlocal": true, "not": true, "or": true, "pass": true,
    "raise": true, "return": true, "try": true, "while": true, "with": true, "yield": true,
    "model_config": true, "model_fields": true
  };

  function isPlainObject(val) {
    return val !== null && typeof val === "object" && !Array.isArray(val);
  }

  function utf8ByteLength(str) {
    var s = String(str || "");
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(s).length;
    }
    var bytes = 0;
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i);
      if (code < 0x80) {
        bytes += 1;
      } else if (code < 0x800) {
        bytes += 2;
      } else if (code >= 0xd800 && code <= 0xdbff) {
        bytes += 4;
        i++;
      } else {
        bytes += 3;
      }
    }
    return bytes;
  }

  // ---------------------------------------------------------------------------
  // 1. JSON + Subset YAML Parser
  // ---------------------------------------------------------------------------
  function stripYamlComment(line) {
    var inSingle = false;
    var inDouble = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line.charAt(i);
      if (ch === "'" && !inDouble) {
        inSingle = !inSingle;
      } else if (ch === '"' && !inSingle && (i === 0 || line.charAt(i - 1) !== "\\")) {
        inDouble = !inDouble;
      } else if (ch === "#" && !inSingle && !inDouble) {
        if (i === 0 || /\s/.test(line.charAt(i - 1))) {
          return line.slice(0, i);
        }
      }
    }
    return line;
  }

  function parseInlineYamlSequence(inner) {
    var items = [];
    var cur = "";
    var depth = 0;
    var inSingle = false;
    var inDouble = false;
    for (var i = 0; i < inner.length; i++) {
      var ch = inner.charAt(i);
      if (ch === "'" && !inDouble) {
        inSingle = !inSingle;
      } else if (ch === '"' && !inSingle && (i === 0 || inner.charAt(i - 1) !== "\\")) {
        inDouble = !inDouble;
      } else if (!inSingle && !inDouble) {
        if (ch === "[" || ch === "{") {
          depth++;
        } else if (ch === "]" || ch === "}") {
          depth--;
        } else if (ch === "," && depth === 0) {
          items.push(parseYamlScalar(cur));
          cur = "";
          continue;
        }
      }
      cur += ch;
    }
    if (cur.trim() !== "") {
      items.push(parseYamlScalar(cur));
    }
    return items;
  }

  function parseYamlScalar(raw) {
    var s = raw.trim();
    if (s === "" || s === "null" || s === "~") {
      return null;
    }
    if (s === "true") {
      return true;
    }
    if (s === "false") {
      return false;
    }
    if (/^-?\d+(?:\.\d+)?$/.test(s)) {
      return Number(s);
    }
    if ((s.charAt(0) === '"' && s.charAt(s.length - 1) === '"') ||
        (s.charAt(0) === "'" && s.charAt(s.length - 1) === "'")) {
      if (s.charAt(0) === '"') {
        try {
          return JSON.parse(s);
        } catch (_e) {
          return s.slice(1, -1);
        }
      }
      return s.slice(1, -1).replace(/''/g, "'");
    }
    if ((s.charAt(0) === "[" && s.charAt(s.length - 1) === "]") ||
        (s.charAt(0) === "{" && s.charAt(s.length - 1) === "}")) {
      try {
        return JSON.parse(s);
      } catch (_e2) {
        if (s.charAt(0) === "[") {
          var inner = s.slice(1, -1).trim();
          return inner ? parseInlineYamlSequence(inner) : [];
        }
      }
    }
    return s;
  }

  function splitKeyValue(text) {
    var inSingle = false;
    var inDouble = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (ch === "'" && !inDouble) {
        inSingle = !inSingle;
      } else if (ch === '"' && !inSingle && (i === 0 || text.charAt(i - 1) !== "\\")) {
        inDouble = !inDouble;
      } else if (ch === ":" && !inSingle && !inDouble) {
        var next = i + 1 < text.length ? text.charAt(i + 1) : "";
        if (next === "" || next === " " || next === "\t") {
          return {
            key: unquoteKey(text.slice(0, i).trim()),
            val: text.slice(i + 1).trim()
          };
        }
      }
    }
    return null;
  }

  function unquoteKey(k) {
    if ((k.charAt(0) === '"' && k.charAt(k.length - 1) === '"') ||
        (k.charAt(0) === "'" && k.charAt(k.length - 1) === "'")) {
      return k.slice(1, -1);
    }
    return k;
  }

  function parseSubsetYaml(raw) {
    var rawLines = raw.replace(/\r\n?/g, "\n").split("\n");
    var tokens = [];
    for (var i = 0; i < rawLines.length; i++) {
      var cleaned = stripYamlComment(rawLines[i]);
      if (/^\s*$/.test(cleaned)) {
        continue;
      }
      var trimmed = cleaned.trim();
      if (trimmed === "---" || trimmed === "...") {
        continue;
      }
      var indent = 0;
      while (indent < cleaned.length && cleaned.charAt(indent) === " ") {
        indent++;
      }
      if (cleaned.charAt(indent) === "\t") {
        throw new Error("YAML tab indentation on line " + (i + 1) + " is not supported; use spaces.");
      }
      tokens.push({ line: i + 1, indent: indent, text: trimmed });
    }
    if (tokens.length === 0) {
      throw new Error("Input is empty.");
    }

    function readBlockScalar(startIdx, parentIndent, style) {
      var parts = [];
      var idx = startIdx;
      var blockIndent = -1;
      while (idx < tokens.length) {
        var tok = tokens[idx];
        if (tok.indent <= parentIndent) {
          break;
        }
        if (blockIndent < 0) {
          blockIndent = tok.indent;
        }
        parts.push(tok.text);
        idx++;
      }
      var joined = style === ">" ? parts.join(" ") : parts.join("\n");
      return { value: joined, nextIdx: idx };
    }

    function parseNode(idx, expectedIndent) {
      var first = tokens[idx];
      if (first.text === "-" || first.text.indexOf("- ") === 0) {
        return parseSequence(idx, first.indent);
      }
      var kv = splitKeyValue(first.text);
      if (kv !== null) {
        return parseMapping(idx, first.indent);
      }
      if (expectedIndent === 0 && tokens.length === 1) {
        return { value: parseYamlScalar(first.text), nextIdx: idx + 1 };
      }
      throw new Error("Unexpected YAML token on line " + first.line + ": " + first.text);
    }

    function parseSequence(idx, seqIndent) {
      var arr = [];
      while (idx < tokens.length) {
        var tok = tokens[idx];
        if (tok.indent < seqIndent) {
          break;
        }
        if (tok.indent > seqIndent) {
          throw new Error("Unexpected indentation in YAML sequence on line " + tok.line);
        }
        if (tok.text !== "-" && tok.text.indexOf("- ") !== 0) {
          break;
        }
        var rest = tok.text === "-" ? "" : tok.text.slice(2).trim();
        if (rest === "") {
          if (idx + 1 < tokens.length && tokens[idx + 1].indent > seqIndent) {
            var child = parseNode(idx + 1, tokens[idx + 1].indent);
            arr.push(child.value);
            idx = child.nextIdx;
          } else {
            arr.push(null);
            idx++;
          }
          continue;
        }
        var itemKv = splitKeyValue(rest);
        if (itemKv !== null) {
          var obj = {};
          var itemIndent = seqIndent + 2;
          if (itemKv.val === "|" || itemKv.val === ">") {
            var bs = readBlockScalar(idx + 1, seqIndent, itemKv.val);
            obj[itemKv.key] = bs.value;
            idx = bs.nextIdx;
          } else if (itemKv.val === "") {
            if (idx + 1 < tokens.length && tokens[idx + 1].indent > itemIndent) {
              var sub = parseNode(idx + 1, tokens[idx + 1].indent);
              obj[itemKv.key] = sub.value;
              idx = sub.nextIdx;
            } else {
              obj[itemKv.key] = null;
              idx++;
            }
          } else {
            obj[itemKv.key] = parseYamlScalar(itemKv.val);
            idx++;
          }
          if (idx < tokens.length && tokens[idx].indent >= itemIndent &&
              tokens[idx].text !== "-" && tokens[idx].text.indexOf("- ") !== 0) {
            var extraMap = parseMapping(idx, tokens[idx].indent);
            var extraKeys = Object.keys(extraMap.value);
            for (var k = 0; k < extraKeys.length; k++) {
              obj[extraKeys[k]] = extraMap.value[extraKeys[k]];
            }
            idx = extraMap.nextIdx;
          }
          arr.push(obj);
          continue;
        }
        arr.push(parseYamlScalar(rest));
        idx++;
      }
      return { value: arr, nextIdx: idx };
    }

    function parseMapping(idx, mapIndent) {
      var obj = {};
      while (idx < tokens.length) {
        var tok = tokens[idx];
        if (tok.indent < mapIndent) {
          break;
        }
        if (tok.indent > mapIndent) {
          throw new Error("Unexpected indentation in YAML mapping on line " + tok.line);
        }
        if (tok.text === "-" || tok.text.indexOf("- ") === 0) {
          break;
        }
        var kv = splitKeyValue(tok.text);
        if (kv === null) {
          throw new Error("Expected key: value pair in YAML on line " + tok.line);
        }
        if (kv.val === "|" || kv.val === ">") {
          var bs = readBlockScalar(idx + 1, mapIndent, kv.val);
          obj[kv.key] = bs.value;
          idx = bs.nextIdx;
        } else if (kv.val === "") {
          if (idx + 1 < tokens.length && tokens[idx + 1].indent > mapIndent) {
            var child = parseNode(idx + 1, tokens[idx + 1].indent);
            obj[kv.key] = child.value;
            idx = child.nextIdx;
          } else {
            obj[kv.key] = {};
            idx++;
          }
        } else {
          obj[kv.key] = parseYamlScalar(kv.val);
          idx++;
        }
      }
      return { value: obj, nextIdx: idx };
    }

    var parsed = parseNode(0, tokens[0].indent);
    return parsed.value;
  }

  function parseInputText(raw) {
    var trimmed = String(raw || "").trim();
    if (!trimmed) {
      throw new Error("Paste JSON or YAML input to generate schemas.");
    }
    var looksLikeJson = trimmed.charAt(0) === "{" || trimmed.charAt(0) === "[" || trimmed.charAt(0) === '"';
    try {
      var val = JSON.parse(trimmed);
      return { format: "json", value: val };
    } catch (jsonErr) {
      if (looksLikeJson) {
        throw new Error("Invalid JSON: " + jsonErr.message);
      }
      var yamlVal = parseSubsetYaml(trimmed);
      return { format: "yaml", value: yamlVal };
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Identifier & Format Helpers
  // ---------------------------------------------------------------------------
  function toPascalCase(raw, fallback) {
    var parts = String(raw || "").replace(/[^a-zA-Z0-9]+/g, " ").trim().split(/\s+/);
    var out = "";
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (!p) {
        continue;
      }
      out += p.charAt(0).toUpperCase() + p.slice(1);
    }
    if (!out) {
      out = fallback || "RootPayload";
    }
    if (/^[0-9]/.test(out)) {
      out = "Model" + out;
    }
    return out;
  }

  function singularize(name) {
    var s = String(name || "Item");
    if (s.length > 3 && s.slice(-3).toLowerCase() === "ies") {
      return s.slice(0, -3) + "y";
    }
    if (s.length > 2 && s.charAt(s.length - 1).toLowerCase() === "s" && s.charAt(s.length - 2).toLowerCase() !== "s") {
      return s.slice(0, -1);
    }
    return s + "Item";
  }

  function toKebabCase(raw) {
    return String(raw || "payload")
      .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "payload";
  }

  function toPythonIdentifier(key, usedMap) {
    var cleaned = String(key || "field")
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .replace(/[^a-zA-Z0-9_]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .toLowerCase();
    if (!cleaned || /^[0-9]/.test(cleaned)) {
      cleaned = "field_" + (cleaned || "val");
    }
    if (PY_KEYWORDS[cleaned]) {
      cleaned = cleaned + "_";
    }
    var candidate = cleaned;
    var idx = 2;
    while (usedMap[candidate]) {
      candidate = cleaned + "_" + idx;
      idx++;
    }
    usedMap[candidate] = true;
    return candidate;
  }

  function isValidTsIdentifier(key) {
    return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key);
  }

  function detectStringFormat(str) {
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str)) {
      return "uuid";
    }
    if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(str)) {
      return "email";
    }
    if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(str)) {
      return "date-time";
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      return "date";
    }
    if (/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(str)) {
      return "uri";
    }
    if (/^(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)$/.test(str)) {
      return "ipv4";
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // 3. Type Inference IR
  // ---------------------------------------------------------------------------
  function mergeIrs(a, b) {
    if (!a) {
      return b;
    }
    if (!b) {
      return a;
    }
    if (a.kind === "unknown") {
      return b;
    }
    if (b.kind === "unknown") {
      return a;
    }
    if (a.kind === "null" && b.kind === "null") {
      return a;
    }
    if (a.kind === "null") {
      return { kind: "nullable", inner: b };
    }
    if (b.kind === "null") {
      return { kind: "nullable", inner: a };
    }
    if (a.kind === "nullable" || b.kind === "nullable") {
      var innerA = a.kind === "nullable" ? a.inner : a;
      var innerB = b.kind === "nullable" ? b.inner : b;
      return { kind: "nullable", inner: mergeIrs(innerA, innerB) };
    }
    if ((a.kind === "integer" && b.kind === "number") || (a.kind === "number" && b.kind === "integer")) {
      return { kind: "number" };
    }
    if (a.kind === "string" && b.kind === "string") {
      if (a.format && a.format === b.format) {
        return { kind: "string", format: a.format };
      }
      return { kind: "string", format: null };
    }
    if (a.kind === b.kind && (a.kind === "integer" || a.kind === "number" || a.kind === "boolean")) {
      return { kind: a.kind };
    }
    if (a.kind === "array" && b.kind === "array") {
      return { kind: "array", item: mergeIrs(a.item, b.item) };
    }
    if (a.kind === "object" && b.kind === "object") {
      var mapA = {};
      var mapB = {};
      var order = [];
      var i;
      for (i = 0; i < a.fields.length; i++) {
        mapA[a.fields[i].key] = a.fields[i];
        order.push(a.fields[i].key);
      }
      for (i = 0; i < b.fields.length; i++) {
        mapB[b.fields[i].key] = b.fields[i];
        if (!mapA[b.fields[i].key]) {
          order.push(b.fields[i].key);
        }
      }
      var mergedFields = [];
      for (i = 0; i < order.length; i++) {
        var key = order[i];
        var fa = mapA[key];
        var fb = mapB[key];
        if (fa && fb) {
          mergedFields.push({
            key: key,
            ir: mergeIrs(fa.ir, fb.ir),
            optional: Boolean(fa.optional || fb.optional),
            nullable: Boolean(fa.nullable || fb.nullable)
          });
        } else {
          var existing = fa || fb;
          mergedFields.push({
            key: key,
            ir: existing.ir,
            optional: true,
            nullable: Boolean(existing.nullable)
          });
        }
      }
      return { kind: "object", name: a.name || b.name, fields: mergedFields };
    }

    var variants = [];
    function pushVariant(v) {
      if (v.kind === "union") {
        for (var j = 0; j < v.variants.length; j++) {
          pushVariant(v.variants[j]);
        }
        return;
      }
      for (var k = 0; k < variants.length; k++) {
        if (variants[k].kind === v.kind && v.kind !== "object" && v.kind !== "array") {
          variants[k] = mergeIrs(variants[k], v);
          return;
        }
      }
      variants.push(v);
    }
    pushVariant(a);
    pushVariant(b);
    if (variants.length === 1) {
      return variants[0];
    }
    return { kind: "union", variants: variants };
  }

  function inferIr(value, nameHint, opts) {
    var detectFormats = !opts || opts.detectFormats !== false;
    if (value === null || value === undefined) {
      return { kind: "null" };
    }
    if (typeof value === "boolean") {
      return { kind: "boolean" };
    }
    if (typeof value === "number") {
      if (Math.floor(value) === value && isFinite(value)) {
        return { kind: "integer" };
      }
      return { kind: "number" };
    }
    if (typeof value === "string") {
      return { kind: "string", format: detectFormats ? detectStringFormat(value) : null };
    }
    if (Array.isArray(value)) {
      if (value.length === 0) {
        return { kind: "array", item: { kind: "unknown" } };
      }
      var itemHint = singularize(nameHint || "Item");
      var merged = null;
      for (var i = 0; i < value.length; i++) {
        var itemIr = inferIr(value[i], itemHint, opts);
        merged = mergeIrs(merged, itemIr);
      }
      return { kind: "array", item: merged || { kind: "unknown" } };
    }
    if (isPlainObject(value)) {
      var keys = Object.keys(value);
      var fields = [];
      for (var j = 0; j < keys.length; j++) {
        var key = keys[j];
        var rawChild = value[key];
        var childHint = toPascalCase(key, "SubModel");
        if (rawChild === null) {
          fields.push({
            key: key,
            ir: { kind: "unknown" },
            optional: Boolean(opts && opts.makeNullableOptional !== false),
            nullable: true
          });
        } else {
          var childIr = inferIr(rawChild, childHint, opts);
          var isNullable = false;
          if (childIr.kind === "nullable") {
            isNullable = true;
            childIr = childIr.inner;
          }
          fields.push({
            key: key,
            ir: childIr,
            optional: isNullable && Boolean(opts && opts.makeNullableOptional !== false),
            nullable: isNullable
          });
        }
      }
      return {
        kind: "object",
        name: toPascalCase(nameHint, "RootPayload"),
        fields: fields
      };
    }
    return { kind: "unknown" };
  }

  // Collect named object models in bottom-up dependency order
  function collectNamedObjects(ir) {
    var models = [];
    var usedNames = {};

    function assignUniqueName(desired) {
      var base = toPascalCase(desired, "Model");
      var candidate = base;
      var n = 2;
      while (usedNames[candidate]) {
        candidate = base + n;
        n++;
      }
      usedNames[candidate] = true;
      return candidate;
    }

    function walk(node, nameMap) {
      if (!node) {
        return;
      }
      if (node.kind === "nullable") {
        walk(node.inner, nameMap);
        return;
      }
      if (node.kind === "array") {
        walk(node.item, nameMap);
        return;
      }
      if (node.kind === "union") {
        for (var i = 0; i < node.variants.length; i++) {
          walk(node.variants[i], nameMap);
        }
        return;
      }
      if (node.kind === "object") {
        for (var j = 0; j < node.fields.length; j++) {
          walk(node.fields[j].ir, nameMap);
        }
        var unique = assignUniqueName(node.name);
        models.push({ name: unique, ir: node });
        nameMap.push({ ir: node, name: unique });
      }
    }

    var refList = [];
    walk(ir, refList);

    function findName(node) {
      for (var i = 0; i < refList.length; i++) {
        if (refList[i].ir === node) {
          return refList[i].name;
        }
      }
      return node.name || "Model";
    }

    return { models: models, findName: findName };
  }

  // ---------------------------------------------------------------------------
  // 4. JSON Schema Draft-2020-12 Generator
  // ---------------------------------------------------------------------------
  function generateJsonSchema(ir, opts) {
    var options = opts || {};
    var rootName = toPascalCase(options.rootName || "RootPayload", "RootPayload");
    var strictObjects = options.strictObjects !== false;
    var useDefs = Boolean(options.useDefs);
    var collected = collectNamedObjects(ir);
    var defs = {};

    function nodeToSchema(node, isRoot) {
      if (!node || node.kind === "unknown") {
        return {};
      }
      if (node.kind === "null") {
        return { type: "null" };
      }
      if (node.kind === "boolean") {
        return { type: "boolean" };
      }
      if (node.kind === "integer") {
        return { type: "integer" };
      }
      if (node.kind === "number") {
        return { type: "number" };
      }
      if (node.kind === "string") {
        var s = { type: "string" };
        if (node.format) {
          s.format = node.format;
        }
        return s;
      }
      if (node.kind === "nullable") {
        var innerSchema = nodeToSchema(node.inner, false);
        if (typeof innerSchema.type === "string") {
          innerSchema.type = [innerSchema.type, "null"];
          return innerSchema;
        }
        return { anyOf: [innerSchema, { type: "null" }] };
      }
      if (node.kind === "array") {
        return {
          type: "array",
          items: nodeToSchema(node.item, false)
        };
      }
      if (node.kind === "union") {
        return {
          anyOf: node.variants.map(function (v) { return nodeToSchema(v, false); })
        };
      }
      if (node.kind === "object") {
        var modelName = collected.findName(node);
        if (useDefs && !isRoot) {
          if (!defs[modelName]) {
            defs[modelName] = buildObjectSchema(node);
          }
          return { "$ref": "#/$defs/" + modelName };
        }
        return buildObjectSchema(node);
      }
      return {};
    }

    function buildObjectSchema(objIr) {
      var props = {};
      var req = [];
      for (var i = 0; i < objIr.fields.length; i++) {
        var f = objIr.fields[i];
        var fieldSchema = nodeToSchema(f.ir, false);
        if (f.nullable) {
          if (Object.keys(fieldSchema).length === 0) {
            fieldSchema = { type: ["string", "number", "boolean", "object", "array", "null"] };
          } else if (typeof fieldSchema.type === "string") {
            fieldSchema.type = [fieldSchema.type, "null"];
          } else if (!fieldSchema.anyOf) {
            fieldSchema = { anyOf: [fieldSchema, { type: "null" }] };
          }
        }
        props[f.key] = fieldSchema;
        if (!f.optional) {
          req.push(f.key);
        }
      }
      var objSchema = {
        type: "object",
        properties: props,
        required: req,
        additionalProperties: !strictObjects
      };
      return objSchema;
    }

    var body = nodeToSchema(ir, true);
    var doc = {
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "$id": "https://example.com/schemas/" + toKebabCase(rootName) + ".schema.json",
      "title": rootName
    };
    var bodyKeys = Object.keys(body);
    for (var k = 0; k < bodyKeys.length; k++) {
      doc[bodyKeys[k]] = body[bodyKeys[k]];
    }
    if (useDefs && Object.keys(defs).length > 0) {
      doc["$defs"] = defs;
    }
    return JSON.stringify(doc, null, 2);
  }

  // ---------------------------------------------------------------------------
  // 5. TypeScript Interface Generator
  // ---------------------------------------------------------------------------
  function generateTypeScript(ir, opts) {
    var options = opts || {};
    var rootName = toPascalCase(options.rootName || "RootPayload", "RootPayload");
    var collected = collectNamedObjects(ir);

    function tsType(node) {
      if (!node || node.kind === "unknown") {
        return "unknown";
      }
      if (node.kind === "null") {
        return "null";
      }
      if (node.kind === "boolean") {
        return "boolean";
      }
      if (node.kind === "integer" || node.kind === "number") {
        return "number";
      }
      if (node.kind === "string") {
        return "string";
      }
      if (node.kind === "nullable") {
        return tsType(node.inner) + " | null";
      }
      if (node.kind === "array") {
        var itemStr = tsType(node.item);
        if (itemStr.indexOf(" | ") >= 0) {
          return "Array<" + itemStr + ">";
        }
        return itemStr + "[]";
      }
      if (node.kind === "union") {
        return node.variants.map(tsType).join(" | ");
      }
      if (node.kind === "object") {
        return collected.findName(node);
      }
      return "unknown";
    }

    var blocks = [];
    // Emit root interface first, then child interfaces (reverse bottom-up = top-down)
    for (var i = collected.models.length - 1; i >= 0; i--) {
      var model = collected.models[i];
      var lines = ["export interface " + model.name + " {"];
      var fields = model.ir.fields;
      for (var j = 0; j < fields.length; j++) {
        var f = fields[j];
        var keyText = isValidTsIdentifier(f.key) ? f.key : JSON.stringify(f.key);
        var optMark = f.optional ? "?" : "";
        var tStr = tsType(f.ir);
        if (f.nullable && tStr.indexOf("| null") < 0 && tStr !== "null") {
          tStr += " | null";
        }
        var comment = f.ir && f.ir.kind === "string" && f.ir.format ? " // format: " + f.ir.format : "";
        lines.push("  " + keyText + optMark + ": " + tStr + ";" + comment);
      }
      lines.push("}");
      blocks.push(lines.join("\n"));
    }

    if (ir.kind !== "object") {
      blocks.unshift("export type " + rootName + " = " + tsType(ir) + ";");
    }
    return blocks.join("\n\n");
  }

  // ---------------------------------------------------------------------------
  // 6. Zod Schema Generator
  // ---------------------------------------------------------------------------
  function generateZod(ir, opts) {
    var options = opts || {};
    var rootName = toPascalCase(options.rootName || "RootPayload", "RootPayload");
    var strictObjects = options.strictObjects !== false;
    var collected = collectNamedObjects(ir);

    function zodExpr(node) {
      if (!node || node.kind === "unknown") {
        return "z.unknown()";
      }
      if (node.kind === "null") {
        return "z.null()";
      }
      if (node.kind === "boolean") {
        return "z.boolean()";
      }
      if (node.kind === "integer") {
        return "z.number().int()";
      }
      if (node.kind === "number") {
        return "z.number()";
      }
      if (node.kind === "string") {
        if (node.format === "uuid") {
          return "z.string().uuid()";
        }
        if (node.format === "email") {
          return "z.string().email()";
        }
        if (node.format === "uri") {
          return "z.string().url()";
        }
        if (node.format === "date-time") {
          return "z.string().datetime({ offset: true })";
        }
        if (node.format === "date") {
          return "z.string().date()";
        }
        if (node.format === "ipv4") {
          return "z.string().ip({ version: \"v4\" })";
        }
        return "z.string()";
      }
      if (node.kind === "nullable") {
        return zodExpr(node.inner) + ".nullable()";
      }
      if (node.kind === "array") {
        return "z.array(" + zodExpr(node.item) + ")";
      }
      if (node.kind === "union") {
        if (node.variants.length < 2) {
          return zodExpr(node.variants[0]);
        }
        return "z.union([" + node.variants.map(zodExpr).join(", ") + "])";
      }
      if (node.kind === "object") {
        return collected.findName(node) + "Schema";
      }
      return "z.unknown()";
    }

    var blocks = ['import { z } from "zod";'];
    for (var i = 0; i < collected.models.length; i++) {
      var model = collected.models[i];
      var lines = ["export const " + model.name + "Schema = z.object({"];
      var fields = model.ir.fields;
      for (var j = 0; j < fields.length; j++) {
        var f = fields[j];
        var keyText = isValidTsIdentifier(f.key) ? f.key : JSON.stringify(f.key);
        var expr = zodExpr(f.ir);
        if (f.nullable && expr.indexOf(".nullable()") < 0) {
          expr += ".nullable()";
        }
        if (f.optional) {
          expr += ".optional()";
        }
        var comma = j < fields.length - 1 ? "," : "";
        lines.push("  " + keyText + ": " + expr + comma);
      }
      lines.push(strictObjects ? "}).strict();" : "});");
      blocks.push(lines.join("\n"));
    }

    if (ir.kind !== "object") {
      blocks.push("export const " + rootName + "Schema = " + zodExpr(ir) + ";");
    }
    var inferName = ir.kind === "object" ? collected.findName(ir) : rootName;
    blocks.push("export type " + inferName + " = z.infer<typeof " + inferName + "Schema>;");
    return blocks.join("\n\n");
  }

  // ---------------------------------------------------------------------------
  // 7. Pydantic v2 BaseModel Generator
  // ---------------------------------------------------------------------------
  function generatePydantic(ir, opts) {
    var options = opts || {};
    var rootName = toPascalCase(options.rootName || "RootPayload", "RootPayload");
    var strictObjects = options.strictObjects !== false;
    var collected = collectNamedObjects(ir);

    var imports = {
      annotations: true,
      any: false,
      datetime: false,
      date: false,
      uuid: false,
      ipv4: false,
      emailStr: false,
      anyUrl: false,
      field: false,
      configDict: strictObjects
    };

    function pyType(node) {
      if (!node || node.kind === "unknown") {
        imports.any = true;
        return "Any";
      }
      if (node.kind === "null") {
        return "None";
      }
      if (node.kind === "boolean") {
        return "bool";
      }
      if (node.kind === "integer") {
        return "int";
      }
      if (node.kind === "number") {
        return "float";
      }
      if (node.kind === "string") {
        if (node.format === "email") {
          imports.emailStr = true;
          return "EmailStr";
        }
        if (node.format === "uri") {
          imports.anyUrl = true;
          return "AnyUrl";
        }
        if (node.format === "uuid") {
          imports.uuid = true;
          return "UUID";
        }
        if (node.format === "date-time") {
          imports.datetime = true;
          return "datetime";
        }
        if (node.format === "date") {
          imports.date = true;
          return "date";
        }
        if (node.format === "ipv4") {
          imports.ipv4 = true;
          return "IPv4Address";
        }
        return "str";
      }
      if (node.kind === "nullable") {
        return pyType(node.inner) + " | None";
      }
      if (node.kind === "array") {
        return "list[" + pyType(node.item) + "]";
      }
      if (node.kind === "union") {
        return node.variants.map(pyType).join(" | ");
      }
      if (node.kind === "object") {
        return collected.findName(node);
      }
      imports.any = true;
      return "Any";
    }

    var classBlocks = [];
    for (var i = 0; i < collected.models.length; i++) {
      var model = collected.models[i];
      var usedFieldNames = {};
      var aliasUsed = false;
      var lines = ["class " + model.name + "(BaseModel):"];
      var fieldLines = [];
      var fields = model.ir.fields;

      for (var j = 0; j < fields.length; j++) {
        var f = fields[j];
        var pyName = toPythonIdentifier(f.key, usedFieldNames);
        var needsAlias = pyName !== f.key;
        if (needsAlias) {
          aliasUsed = true;
          imports.field = true;
        }
        var tStr = pyType(f.ir);
        if (f.nullable && tStr.indexOf("| None") < 0 && tStr !== "None") {
          tStr += " | None";
        }
        if (f.optional && tStr.indexOf("| None") < 0 && tStr !== "None") {
          tStr += " | None";
        }
        var rhs = "";
        if (needsAlias && f.optional) {
          rhs = " = Field(default=None, alias=" + JSON.stringify(f.key) + ")";
        } else if (needsAlias) {
          rhs = " = Field(alias=" + JSON.stringify(f.key) + ")";
        } else if (f.optional) {
          rhs = " = None";
        }
        fieldLines.push("    " + pyName + ": " + tStr + rhs);
      }

      if (strictObjects || aliasUsed) {
        var cfgParts = [];
        if (strictObjects) {
          cfgParts.push('extra="forbid"');
        }
        if (aliasUsed) {
          cfgParts.push("populate_by_name=True");
        }
        imports.configDict = true;
        lines.push("    model_config = ConfigDict(" + cfgParts.join(", ") + ")");
      }
      if (fieldLines.length === 0) {
        lines.push("    pass");
      } else {
        for (var fl = 0; fl < fieldLines.length; fl++) {
          lines.push(fieldLines[fl]);
        }
      }
      classBlocks.push(lines.join("\n"));
    }

    var rootAliasLine = null;
    if (ir.kind !== "object") {
      rootAliasLine = rootName + " = " + pyType(ir);
    }

    var importLines = ["from __future__ import annotations", ""];
    if (imports.datetime && imports.date) {
      importLines.push("from datetime import date, datetime");
    } else if (imports.datetime) {
      importLines.push("from datetime import datetime");
    } else if (imports.date) {
      importLines.push("from datetime import date");
    }
    if (imports.ipv4) {
      importLines.push("from ipaddress import IPv4Address");
    }
    if (imports.any) {
      importLines.push("from typing import Any");
    }
    if (imports.uuid) {
      importLines.push("from uuid import UUID");
    }

    var pydanticImports = [];
    if (imports.anyUrl) { pydanticImports.push("AnyUrl"); }
    pydanticImports.push("BaseModel");
    if (imports.configDict) { pydanticImports.push("ConfigDict"); }
    if (imports.emailStr) { pydanticImports.push("EmailStr"); }
    if (imports.field) { pydanticImports.push("Field"); }
    importLines.push("from pydantic import " + pydanticImports.join(", "));

    var sections = [importLines.join("\n")];
    for (var c = 0; c < classBlocks.length; c++) {
      sections.push(classBlocks[c]);
    }
    if (rootAliasLine) {
      sections.push(rootAliasLine);
    }
    return sections.join("\n\n");
  }

  // ---------------------------------------------------------------------------
  // 8. TOON (Token-Oriented Object Notation) Encoder
  // ---------------------------------------------------------------------------
  function isToonPrimitive(v) {
    return v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean";
  }

  function formatToonScalar(v) {
    if (v === null || v === undefined) {
      return "null";
    }
    if (typeof v === "boolean" || typeof v === "number") {
      return String(v);
    }
    var s = String(v);
    if (s === "" || /^\s|\s$/.test(s) || /[,:\n\r"\\]/.test(s) ||
        s === "true" || s === "false" || s === "null" || /^-?\d+(?:\.\d+)?$/.test(s)) {
      return JSON.stringify(s);
    }
    return s;
  }

  function formatToonKey(k) {
    if (/^[A-Za-z0-9_.-]+$/.test(k)) {
      return k;
    }
    return JSON.stringify(k);
  }

  function detectUniformPrimitiveObjectArray(arr) {
    if (!Array.isArray(arr) || arr.length === 0) {
      return null;
    }
    if (!isPlainObject(arr[0])) {
      return null;
    }
    var cols = Object.keys(arr[0]);
    if (cols.length === 0) {
      return null;
    }
    for (var i = 0; i < arr.length; i++) {
      var item = arr[i];
      if (!isPlainObject(item)) {
        return null;
      }
      var keys = Object.keys(item);
      if (keys.length !== cols.length) {
        return null;
      }
      for (var c = 0; c < cols.length; c++) {
        var col = cols[c];
        if (!Object.prototype.hasOwnProperty.call(item, col) || !isToonPrimitive(item[col])) {
          return null;
        }
      }
    }
    return cols;
  }

  function detectPrimitiveArray(arr) {
    if (!Array.isArray(arr)) {
      return false;
    }
    for (var i = 0; i < arr.length; i++) {
      if (!isToonPrimitive(arr[i])) {
        return false;
      }
    }
    return true;
  }

  function encodeToon(value) {
    var lines = [];

    function writeValue(keyPrefix, val, indentLevel) {
      var pad = "";
      for (var p = 0; p < indentLevel; p++) {
        pad += "  ";
      }
      if (isToonPrimitive(val)) {
        if (keyPrefix !== null) {
          lines.push(pad + formatToonKey(keyPrefix) + ": " + formatToonScalar(val));
        } else {
          lines.push(pad + formatToonScalar(val));
        }
        return;
      }
      if (Array.isArray(val)) {
        var cols = detectUniformPrimitiveObjectArray(val);
        var label = keyPrefix !== null ? formatToonKey(keyPrefix) : "";
        if (cols) {
          lines.push(pad + label + "[" + val.length + "]{" + cols.map(formatToonKey).join(",") + "}:");
          for (var r = 0; r < val.length; r++) {
            var rowCells = [];
            for (var c = 0; c < cols.length; c++) {
              rowCells.push(formatToonScalar(val[r][cols[c]]));
            }
            lines.push(pad + "  " + rowCells.join(","));
          }
          return;
        }
        if (detectPrimitiveArray(val)) {
          var primCells = val.map(formatToonScalar).join(",");
          lines.push(pad + label + "[" + val.length + "]:" + (primCells ? " " + primCells : ""));
          return;
        }
        lines.push(pad + label + "[" + val.length + "]:");
        for (var i = 0; i < val.length; i++) {
          var elem = val[i];
          if (isToonPrimitive(elem)) {
            lines.push(pad + "  - " + formatToonScalar(elem));
          } else if (isPlainObject(elem)) {
            var eKeys = Object.keys(elem);
            if (eKeys.length === 0) {
              lines.push(pad + "  - {}");
            } else {
              var firstK = eKeys[0];
              if (isToonPrimitive(elem[firstK])) {
                lines.push(pad + "  - " + formatToonKey(firstK) + ": " + formatToonScalar(elem[firstK]));
                for (var ek = 1; ek < eKeys.length; ek++) {
                  writeValue(eKeys[ek], elem[eKeys[ek]], indentLevel + 2);
                }
              } else {
                lines.push(pad + "  -");
                for (var ek2 = 0; ek2 < eKeys.length; ek2++) {
                  writeValue(eKeys[ek2], elem[eKeys[ek2]], indentLevel + 2);
                }
              }
            }
          } else {
            lines.push(pad + "  -");
            writeValue(null, elem, indentLevel + 2);
          }
        }
        return;
      }
      if (isPlainObject(val)) {
        var keys = Object.keys(val);
        if (keyPrefix !== null) {
          if (keys.length === 0) {
            lines.push(pad + formatToonKey(keyPrefix) + ": {}");
            return;
          }
          lines.push(pad + formatToonKey(keyPrefix) + ":");
          indentLevel += 1;
        } else if (keys.length === 0) {
          lines.push(pad + "{}");
          return;
        }
        for (var j = 0; j < keys.length; j++) {
          writeValue(keys[j], val[keys[j]], indentLevel);
        }
      }
    }

    writeValue(null, value, 0);
    return lines.join("\n");
  }

  // ---------------------------------------------------------------------------
  // 9. Payload Size, Structural Token & LLM Context Cost Estimator
  // ---------------------------------------------------------------------------
  function estimateTokens(text) {
    var s = String(text || "");
    if (!s) {
      return 0;
    }
    var tokens = 0;
    // Match identifiers/words, numbers, punctuation clusters, or newlines
    var matches = s.match(/[A-Za-z_]+|\d+(?:\.\d+)?|[{}[\]():,"'`]+|[^\sA-Za-z0-9_{}[\]():,"'`]+|\n/g);
    if (!matches) {
      return Math.ceil(s.length / 4);
    }
    for (var i = 0; i < matches.length; i++) {
      var tok = matches[i];
      if (tok === "\n") {
        tokens += 1;
      } else if (/^[A-Za-z_]+$/.test(tok)) {
        // Split camelCase/snake_case roughly into BPE pieces (~4-5 chars per token)
        tokens += Math.max(1, Math.ceil(tok.length / 4.5));
      } else if (/^\d/.test(tok)) {
        tokens += Math.max(1, Math.ceil(tok.length / 3));
      } else if (/^[{}[\]():,"'`]+$/.test(tok)) {
        // Punctuation clusters often merge partially (e.g., `": "` or `"},`), ~1.5 chars per token
        tokens += Math.max(1, Math.ceil(tok.length / 1.8));
      } else {
        tokens += Math.max(1, Math.ceil(tok.length / 3.5));
      }
    }
    return tokens;
  }

  function collectPayloadStats(value) {
    var stats = {
      totalKeys: 0,
      uniqueKeysMap: {},
      maxDepth: 0,
      objectCount: 0,
      arrayCount: 0,
      leafCount: 0
    };

    function walk(node, depth) {
      if (depth > stats.maxDepth) {
        stats.maxDepth = depth;
      }
      if (Array.isArray(node)) {
        stats.arrayCount += 1;
        for (var i = 0; i < node.length; i++) {
          walk(node[i], depth + 1);
        }
        return;
      }
      if (isPlainObject(node)) {
        stats.objectCount += 1;
        var keys = Object.keys(node);
        for (var j = 0; j < keys.length; j++) {
          stats.totalKeys += 1;
          stats.uniqueKeysMap[keys[j]] = true;
          walk(node[keys[j]], depth + 1);
        }
        return;
      }
      stats.leafCount += 1;
    }

    walk(value, 1);
    return {
      totalKeys: stats.totalKeys,
      uniqueKeys: Object.keys(stats.uniqueKeysMap).length,
      maxDepth: stats.maxDepth,
      objectCount: stats.objectCount,
      arrayCount: stats.arrayCount,
      leafCount: stats.leafCount
    };
  }

  function analyzePayload(rawText, value, toonText) {
    var prettyJson = JSON.stringify(value, null, 2);
    var minifiedJson = JSON.stringify(value);
    var toonStr = typeof toonText === "string" ? toonText : encodeToon(value);

    var rawBytes = utf8ByteLength(rawText);
    var prettyBytes = utf8ByteLength(prettyJson);
    var minifiedBytes = utf8ByteLength(minifiedJson);
    var toonBytes = utf8ByteLength(toonStr);

    var prettyTokens = estimateTokens(prettyJson);
    var minifiedTokens = estimateTokens(minifiedJson);
    var toonTokens = estimateTokens(toonStr);

    var structChars = (prettyJson.match(/[{}[\]":,\s]/g) || []).length;
    var structuralPct = prettyJson.length > 0 ? Math.round((structChars / prettyJson.length) * 1000) / 10 : 0;

    var savingsVsPrettyPct = prettyTokens > 0 ? Math.round(((prettyTokens - toonTokens) / prettyTokens) * 1000) / 10 : 0;
    var savingsVsMinifiedPct = minifiedTokens > 0 ? Math.round(((minifiedTokens - toonTokens) / minifiedTokens) * 1000) / 10 : 0;

    var structure = collectPayloadStats(value);

    var modelCosts = MODEL_RATES.map(function (m) {
      var per10kPretty = (prettyTokens * 10000 / 1000000) * m.inputPer1M;
      var per10kMinified = (minifiedTokens * 10000 / 1000000) * m.inputPer1M;
      var per10kToon = (toonTokens * 10000 / 1000000) * m.inputPer1M;
      return {
        id: m.id,
        name: m.name,
        provider: m.provider,
        inputPer1M: m.inputPer1M,
        pretty10kUsd: per10kPretty,
        minified10kUsd: per10kMinified,
        toon10kUsd: per10kToon,
        savings10kUsd: per10kPretty - per10kToon
      };
    });

    return {
      rawBytes: rawBytes,
      prettyBytes: prettyBytes,
      minifiedBytes: minifiedBytes,
      toonBytes: toonBytes,
      prettyChars: prettyJson.length,
      minifiedChars: minifiedJson.length,
      toonChars: toonStr.length,
      prettyTokens: prettyTokens,
      minifiedTokens: minifiedTokens,
      toonTokens: toonTokens,
      structuralPct: structuralPct,
      savingsVsPrettyPct: savingsVsPrettyPct,
      savingsVsMinifiedPct: savingsVsMinifiedPct,
      structure: structure,
      modelCosts: modelCosts
    };
  }

  // ---------------------------------------------------------------------------
  // 10. Unified Studio Runner & Sample Presets
  // ---------------------------------------------------------------------------
  function convertAll(rawText, opts) {
    var options = opts || {};
    var parsed = parseInputText(rawText);
    var ir = inferIr(parsed.value, options.rootName || "RootPayload", options);
    var jsonSchema = generateJsonSchema(ir, options);
    var typescript = generateTypeScript(ir, options);
    var zod = generateZod(ir, options);
    var pydantic = generatePydantic(ir, options);
    var toon = encodeToon(parsed.value);
    var metrics = analyzePayload(rawText, parsed.value, toon);

    return {
      inputFormat: parsed.format,
      parsedValue: parsed.value,
      ir: ir,
      outputs: {
        json_schema: jsonSchema,
        typescript: typescript,
        zod: zod,
        pydantic: pydantic,
        toon: toon
      },
      metrics: metrics
    };
  }

  var SAMPLE_PRESETS = {
    webhook_order: JSON.stringify({
      event_id: "550e8400-e29b-41d4-a716-446655440000",
      event_type: "invoice.paid",
      created_at: "2026-12-09T09:30:00Z",
      customer: {
        id: "cus_98124",
        email: "billing@acme-robotics.example",
        ip_address: "203.0.113.42",
        webhook_url: "https://hooks.acme-robotics.example/stripe"
      },
      line_items: [
        { sku: "MCP-PRO-01", qty: 2, unit_price: 49.99, tax_exempt: false, coupon: "WINTER20" },
        { sku: "API-MON-02", qty: 1, unit_price: 99.5, tax_exempt: true, coupon: null }
      ],
      total_usd: 199.48,
      paid: true
    }, null, 2),

    mcp_tool_batch: JSON.stringify({
      jsonrpc: "2.0",
      tool_name: "audit_site_readiness",
      executed_at: "2026-12-09T10:15:00Z",
      targets: [
        { domain: "docs.example.com", llms_txt: true, score: 94, latency_ms: 142, status: "ok" },
        { domain: "api.example.com", llms_txt: false, score: 68, latency_ms: 215, status: "warn" },
        { domain: "app.example.com", llms_txt: true, score: 89, latency_ms: 118, status: "ok" },
        { domain: "blog.example.com", llms_txt: false, score: 61, latency_ms: 304, status: "warn" }
      ],
      summary: {
        total_domains: 4,
        pass_rate: 0.5,
        retry_after_date: "2026-12-10"
      }
    }, null, 2),

    yaml_service_config: [
      "# Kubernetes / MCP Microservice Config (Subset YAML)",
      "service_name: billing-schema-worker",
      "owner_email: platform@devpulse.example",
      "endpoint_url: https://api.devpulse.example/v2/validate",
      "replicas: 3",
      "strict_mode: true",
      "env_vars:",
      "  - key: LOG_LEVEL",
      "    value: info",
      "    secret: false",
      "  - key: WEBHOOK_SIGNING_SECRET",
      "    value: whsec_example_token",
      "    secret: true",
      "limits:",
      "  max_payload_kb: 512",
      "  timeout_seconds: 12.5",
      "  fallback_owner: null"
    ].join("\n")
  };

  var api = {
    MODEL_RATES: MODEL_RATES,
    SAMPLE_PRESETS: SAMPLE_PRESETS,
    parseInputText: parseInputText,
    inferIr: inferIr,
    generateJsonSchema: generateJsonSchema,
    generateTypeScript: generateTypeScript,
    generateZod: generateZod,
    generatePydantic: generatePydantic,
    encodeToon: encodeToon,
    estimateTokens: estimateTokens,
    analyzePayload: analyzePayload,
    convertAll: convertAll,
    utf8ByteLength: utf8ByteLength
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.JsonSchemaZodStudioEngine = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
