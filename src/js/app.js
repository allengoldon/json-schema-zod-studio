/*
 * DevPulse JSON Schema, Zod & Pydantic Studio — Zero-Upload Browser Controller
 * Strict CSP compatible: no inline scripts, DOM textContent/createElement only, zero dynamic evaluation, connect-src 'none'.
 */
(function () {
  "use strict";

  var Engine = typeof globalThis !== "undefined" ? globalThis.JsonSchemaZodStudioEngine : null;

  var TAB_META = {
    zod: { label: "Zod Schema", filename: "schema.zod.ts", mime: "text/plain;charset=utf-8" },
    typescript: { label: "TypeScript Interfaces", filename: "types.ts", mime: "text/plain;charset=utf-8" },
    json_schema: { label: "JSON Schema Draft-2020-12", filename: "schema.json", mime: "application/schema+json;charset=utf-8" },
    pydantic: { label: "Pydantic v2 BaseModel", filename: "models.py", mime: "text/x-python;charset=utf-8" },
    toon: { label: "TOON Compact Preview", filename: "payload.toon", mime: "text/plain;charset=utf-8" }
  };

  var state = {
    activeTab: "zod",
    lastResult: null,
    debounceTimer: null
  };

  function byId(id) {
    return typeof document !== "undefined" && document.getElementById ? document.getElementById(id) : null;
  }

  function showToast(msg) {
    var toast = byId("toastMsg");
    if (!toast) {
      return;
    }
    toast.textContent = msg;
    toast.classList.remove("hidden");
    if (typeof setTimeout === "function") {
      setTimeout(function () {
        toast.classList.add("hidden");
      }, 2500);
    }
  }

  function applyTheme(theme) {
    if (typeof document === "undefined" || !document.documentElement) {
      return;
    }
    var next = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", next);
    var btn = byId("themeToggleBtn");
    if (btn) {
      btn.textContent = next === "dark" ? "Light Theme" : "Dark Theme";
    }
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem("devpulse_schema_zod_theme", next);
      }
    } catch (_e) {
      // Ignore storage errors
    }
  }

  function initTheme() {
    var saved = "light";
    try {
      if (typeof localStorage !== "undefined") {
        var raw = localStorage.getItem("devpulse_schema_zod_theme");
        if (raw === "dark" || raw === "light") {
          saved = raw;
        }
      }
    } catch (_e) {
      saved = "light";
    }
    applyTheme(saved);
    var btn = byId("themeToggleBtn");
    if (btn) {
      btn.addEventListener("click", function () {
        var cur = document.documentElement.getAttribute("data-theme") || "light";
        applyTheme(cur === "dark" ? "light" : "dark");
      });
    }
  }

  function copyText(text, label) {
    var content = String(text || "");
    if (!content) {
      showToast("Nothing to copy yet.");
      return;
    }
    if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      navigator.clipboard.writeText(content).then(
        function () { showToast((label || "Output") + " copied to clipboard."); },
        function () { fallbackCopy(content, label); }
      );
      return;
    }
    fallbackCopy(content, label);
  }

  function fallbackCopy(content, label) {
    if (typeof document === "undefined" || !document.body) {
      return;
    }
    var ta = document.createElement("textarea");
    ta.value = content;
    ta.className = "sr-only-copy";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      showToast((label || "Output") + " copied to clipboard.");
    } catch (_e) {
      showToast("Copy failed — select and copy manually.");
    }
    document.body.removeChild(ta);
  }

  function downloadFile(content, filename, mimeType) {
    if (typeof Blob === "undefined" || typeof URL === "undefined" || typeof document === "undefined") {
      return;
    }
    var blob = new Blob([content], { type: mimeType || "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    if (typeof setTimeout === "function") {
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 1000);
    }
  }

  function getOptions() {
    var rootEl = byId("rootNameInput");
    var strictEl = byId("strictObjectsCheckbox");
    var fmtEl = byId("detectFormatsCheckbox");
    var defsEl = byId("useDefsCheckbox");
    var optEl = byId("nullableOptionalCheckbox");
    return {
      rootName: rootEl && rootEl.value.trim() ? rootEl.value.trim() : "RootPayload",
      strictObjects: strictEl ? Boolean(strictEl.checked) : true,
      detectFormats: fmtEl ? Boolean(fmtEl.checked) : true,
      useDefs: defsEl ? Boolean(defsEl.checked) : true,
      makeNullableOptional: optEl ? Boolean(optEl.checked) : true
    };
  }

  function clearChildren(el) {
    while (el && el.firstChild) {
      el.removeChild(el.firstChild);
    }
  }

  function formatUsd(val) {
    if (val < 0.01) {
      return "$" + val.toFixed(4);
    }
    return "$" + val.toFixed(2);
  }

  function setActiveTab(tabKey) {
    if (!TAB_META[tabKey]) {
      return;
    }
    state.activeTab = tabKey;
    var tabBtns = {
      zod: byId("tabZodBtn"),
      typescript: byId("tabTsBtn"),
      json_schema: byId("tabJsonSchemaBtn"),
      pydantic: byId("tabPydanticBtn"),
      toon: byId("tabToonBtn")
    };
    var keys = Object.keys(tabBtns);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (tabBtns[k]) {
        if (k === tabKey) {
          tabBtns[k].classList.add("active");
        } else {
          tabBtns[k].classList.remove("active");
        }
      }
    }
    renderActiveOutput();
  }

  function renderActiveOutput() {
    var outArea = byId("outputCodeArea");
    var outLabel = byId("outputPaneLabel");
    var meta = TAB_META[state.activeTab] || TAB_META.zod;
    if (outLabel) {
      outLabel.textContent = "Generated Output · " + meta.label + " (" + meta.filename + ")";
    }
    if (!outArea) {
      return;
    }
    if (!state.lastResult || !state.lastResult.outputs) {
      outArea.value = "";
      return;
    }
    outArea.value = state.lastResult.outputs[state.activeTab] || "";
  }

  function renderMetrics(res) {
    var m = res.metrics;
    var fmtBadge = byId("detectedFormatBadge");
    if (fmtBadge) {
      fmtBadge.textContent = "Detected: " + res.inputFormat.toUpperCase();
    }

    var sizeVal = byId("kpiBytesValue");
    var sizeSub = byId("kpiBytesSub");
    if (sizeVal) {
      sizeVal.textContent = m.prettyBytes + " B";
    }
    if (sizeSub) {
      sizeSub.textContent = "Minified: " + m.minifiedBytes + " B · TOON: " + m.toonBytes + " B";
    }

    var tokVal = byId("kpiTokensValue");
    var tokSub = byId("kpiTokensSub");
    if (tokVal) {
      tokVal.textContent = String(m.prettyTokens);
    }
    if (tokSub) {
      tokSub.textContent = "Minified: " + m.minifiedTokens + " · TOON: " + m.toonTokens + " tokens";
    }

    var saveVal = byId("kpiSavingsValue");
    var saveSub = byId("kpiSavingsSub");
    if (saveVal) {
      saveVal.textContent = (m.savingsVsPrettyPct >= 0 ? "-" : "+") + Math.abs(m.savingsVsPrettyPct).toFixed(1) + "%";
    }
    if (saveSub) {
      saveSub.textContent = "vs Minified JSON: " + (m.savingsVsMinifiedPct >= 0 ? "-" : "+") + Math.abs(m.savingsVsMinifiedPct).toFixed(1) + "%";
    }

    var structVal = byId("kpiStructValue");
    var structSub = byId("kpiStructSub");
    if (structVal) {
      structVal.textContent = m.structuralPct.toFixed(1) + "%";
    }
    if (structSub) {
      structSub.textContent = m.structure.totalKeys + " keys · depth " + m.structure.maxDepth + " · " + m.structure.leafCount + " values";
    }

    var tbody = byId("costTableBody");
    if (!tbody) {
      return;
    }
    clearChildren(tbody);
    for (var i = 0; i < m.modelCosts.length; i++) {
      var rowData = m.modelCosts[i];
      var tr = document.createElement("tr");

      var tdModel = document.createElement("td");
      var strong = document.createElement("strong");
      strong.textContent = rowData.name;
      tdModel.appendChild(strong);
      var subSpan = document.createElement("div");
      subSpan.className = "muted-small";
      subSpan.textContent = rowData.provider + " ($" + rowData.inputPer1M.toFixed(2) + " / 1M)";
      tdModel.appendChild(subSpan);

      var tdPretty = document.createElement("td");
      tdPretty.textContent = formatUsd(rowData.pretty10kUsd);

      var tdMin = document.createElement("td");
      tdMin.textContent = formatUsd(rowData.minified10kUsd);

      var tdToon = document.createElement("td");
      tdToon.textContent = formatUsd(rowData.toon10kUsd);

      var tdSave = document.createElement("td");
      tdSave.textContent = (rowData.savings10kUsd >= 0 ? "Save " : "+") + formatUsd(Math.abs(rowData.savings10kUsd));

      tr.appendChild(tdModel);
      tr.appendChild(tdPretty);
      tr.appendChild(tdMin);
      tr.appendChild(tdToon);
      tr.appendChild(tdSave);
      tbody.appendChild(tr);
    }
  }

  function runConversion() {
    if (!Engine) {
      return;
    }
    var inputEl = byId("payloadInput");
    var errEl = byId("studioErrorAlert");
    if (!inputEl) {
      return;
    }
    try {
      var res = Engine.convertAll(inputEl.value, getOptions());
      state.lastResult = res;
      if (errEl) {
        errEl.classList.add("hidden");
        errEl.textContent = "";
      }
      renderActiveOutput();
      renderMetrics(res);
    } catch (err) {
      state.lastResult = null;
      if (errEl) {
        errEl.textContent = err && err.message ? err.message : String(err);
        errEl.classList.remove("hidden");
      }
      renderActiveOutput();
    }
  }

  function scheduleRun() {
    if (state.debounceTimer && typeof clearTimeout === "function") {
      clearTimeout(state.debounceTimer);
    }
    if (typeof setTimeout === "function") {
      state.debounceTimer = setTimeout(runConversion, 140);
    } else {
      runConversion();
    }
  }

  function loadSample(key, rootName, shouldRun) {
    if (!Engine || !Engine.SAMPLE_PRESETS || !Engine.SAMPLE_PRESETS[key]) {
      return;
    }
    var inputEl = byId("payloadInput");
    var rootEl = byId("rootNameInput");
    if (inputEl) {
      inputEl.value = Engine.SAMPLE_PRESETS[key];
    }
    if (rootEl && rootName) {
      rootEl.value = rootName;
    }
    if (shouldRun !== false) {
      runConversion();
    }
  }

  function wireFileInput() {
    var fileInput = byId("payloadFileInput");
    var targetArea = byId("payloadInput");
    if (!fileInput || !targetArea) {
      return;
    }
    fileInput.addEventListener("change", function () {
      var files = fileInput.files;
      if (!files || !files.length) {
        return;
      }
      var reader = new FileReader();
      reader.onload = function (ev) {
        if (ev && ev.target && typeof ev.target.result === "string") {
          targetArea.value = ev.target.result;
          runConversion();
          showToast("Loaded local file: " + files[0].name);
        }
      };
      reader.readAsText(files[0]);
      fileInput.value = "";
    });
  }

  function initWorkbench() {
    var wb = byId("schemaWorkbench");
    if (!wb || !Engine) {
      return;
    }
    var defaultTab = wb.getAttribute("data-default-tab") || "zod";
    loadSample("webhook_order", "InvoiceWebhook", false);
    setActiveTab(defaultTab);
    runConversion();

    var tabMap = {
      tabZodBtn: "zod",
      tabTsBtn: "typescript",
      tabJsonSchemaBtn: "json_schema",
      tabPydanticBtn: "pydantic",
      tabToonBtn: "toon"
    };
    var tabIds = Object.keys(tabMap);
    for (var i = 0; i < tabIds.length; i++) {
      (function (btnId, tabKey) {
        var b = byId(btnId);
        if (b) {
          b.addEventListener("click", function () {
            setActiveTab(tabKey);
          });
        }
      })(tabIds[i], tabMap[tabIds[i]]);
    }

    var sampleWebhookBtn = byId("sampleWebhookBtn");
    if (sampleWebhookBtn) {
      sampleWebhookBtn.addEventListener("click", function () {
        loadSample("webhook_order", "InvoiceWebhook", true);
      });
    }
    var sampleMcpBtn = byId("sampleMcpBatchBtn");
    if (sampleMcpBtn) {
      sampleMcpBtn.addEventListener("click", function () {
        loadSample("mcp_tool_batch", "McpAuditResult", true);
      });
    }
    var sampleYamlBtn = byId("sampleYamlBtn");
    if (sampleYamlBtn) {
      sampleYamlBtn.addEventListener("click", function () {
        loadSample("yaml_service_config", "ServiceConfig", true);
      });
    }

    var convertBtn = byId("convertNowBtn");
    if (convertBtn) {
      convertBtn.addEventListener("click", runConversion);
    }

    var prettyBtn = byId("prettyJsonBtn");
    if (prettyBtn) {
      prettyBtn.addEventListener("click", function () {
        var inp = byId("payloadInput");
        if (!inp) {
          return;
        }
        try {
          var parsed = Engine.parseInputText(inp.value);
          inp.value = JSON.stringify(parsed.value, null, 2);
          runConversion();
          showToast("Normalized input to pretty JSON.");
        } catch (err) {
          showToast(err && err.message ? err.message : "Could not parse input.");
        }
      });
    }

    var clearBtn = byId("clearInputBtn");
    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        var inp = byId("payloadInput");
        if (inp) {
          inp.value = "";
        }
        runConversion();
      });
    }

    var copyOutBtn = byId("copyOutputBtn");
    if (copyOutBtn) {
      copyOutBtn.addEventListener("click", function () {
        var outArea = byId("outputCodeArea");
        var meta = TAB_META[state.activeTab] || TAB_META.zod;
        copyText(outArea ? outArea.value : "", meta.label);
      });
    }

    var downloadOutBtn = byId("downloadOutputBtn");
    if (downloadOutBtn) {
      downloadOutBtn.addEventListener("click", function () {
        var outArea = byId("outputCodeArea");
        if (!outArea || !outArea.value) {
          showToast("Generate output before downloading.");
          return;
        }
        var meta = TAB_META[state.activeTab] || TAB_META.zod;
        downloadFile(outArea.value + "\n", meta.filename, meta.mime);
        showToast("Downloaded " + meta.filename);
      });
    }

    var inputEl = byId("payloadInput");
    if (inputEl) {
      inputEl.addEventListener("input", scheduleRun);
    }

    var optionIds = [
      "rootNameInput",
      "strictObjectsCheckbox",
      "detectFormatsCheckbox",
      "useDefsCheckbox",
      "nullableOptionalCheckbox"
    ];
    for (var j = 0; j < optionIds.length; j++) {
      var optEl = byId(optionIds[j]);
      if (optEl) {
        optEl.addEventListener("change", runConversion);
        if (optionIds[j] === "rootNameInput") {
          optEl.addEventListener("input", scheduleRun);
        }
      }
    }

    wireFileInput();
  }

  function boot() {
    initTheme();
    initWorkbench();
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading" && document.addEventListener) {
      document.addEventListener("DOMContentLoaded", boot);
    } else {
      boot();
    }
  }
})();
