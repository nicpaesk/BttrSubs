(() => {
  const form = document.querySelector("#extras");
  const field = (name) => form.elements.namedItem(name);
  const el = (id) => document.getElementById(id);
  const status = (text) => (el("status").textContent = text);
  function show() {
    const backend = field("backend").value,
      api = backend === "api",
      codex = backend === "codex";
    const auth = field("codexAuth").value,
      fallback = api && field("fallbackPlan").checked;
    const visible = {
      itunes: field("itunes").checked,
      ai: api || codex,
      api,
      codex,
      paid: api || (codex && auth === "key"),
      either: codex || fallback,
      plan: fallback || (codex && auth === "plan"),
      key: codex && auth === "key"
    };
    document.querySelectorAll("[data-show]").forEach((node) => (node.hidden = !visible[node.dataset.show]));
  }
  function fill(settings) {
    for (const [k, v] of Object.entries(settings)) {
      const input = field(k);
      if (!input) continue;
      if (input.type === "checkbox") input.checked = v;
      else input.value = v;
    }
    for (const k of ["key", "tmdb", "codexKey"]) {
      field(k).value = "";
      field(k).placeholder = settings["has" + k[0].toUpperCase() + k.slice(1)] ? "Saved · blank keeps it" : "";
    }
    show();
  }
  const rate = (hits, total) => (total ? Math.round((hits / total) * 100) + "%" : "—");
  function report({ apple, active, auth, quota, totals, usage, jobs }) {
    el("apple").textContent =
      apple.status +
      " · " +
      apple.tracks +
      " tracks · " +
      apple.failures +
      " failures · cache " +
      rate(apple.hits, apple.hits + apple.searches + apple.failures);
    el("auth").textContent =
      auth +
      " · Quota used " +
      (quota?.usedPercent != null ? quota.usedPercent + "%" : "unavailable") +
      " · Purchased credits " +
      (quota?.credits ?? "unavailable");
    const text = [
      active +
        " · " +
        totals.success +
        " completed · " +
        totals.failed +
        " failed or cancelled · cache " +
        rate(totals.hits, totals.success + totals.failed + totals.hits),
      usage.day + " UTC · " + usage.tokens + " tokens counted against budget (includes reservations)"
    ];
    for (const [backend, u] of Object.entries(usage.byBackend)) {
      text.push(
        backend +
          " · " +
          u.requests +
          " requests · " +
          u.reported +
          " reported tokens" +
          (u.missing ? " (usage unavailable for " + u.missing + ")" : "") +
          " · Cost " +
          (u.unpriced === u.requests ? "unavailable" : "$" + u.cost.toFixed(5) + " estimated" + (u.unpriced ? " (partial)" : ""))
      );
    }
    el("stats").textContent = text.join("\n");
    el("jobs").replaceChildren();
    for (const job of jobs) {
      const row = document.createElement("p");
      row.textContent =
        [new Date(job.at).toLocaleString(), job.from + " → " + job.to, job.backend, job.state, job.progress + "/" + job.total, job.error]
          .filter(Boolean)
          .join(" · ") + " ";
      if (job.state !== "done") {
        const button = document.createElement("button");
        button.className = "btn small";
        button.textContent = job.state === "running" ? "Cancel" : "Retry";
        button.onclick = () => call(button.textContent.toLowerCase(), job.id);
        row.append(button);
      }
      el("jobs").append(row);
    }
  }
  async function call(action, id) {
    try {
      if (action === "clear" && !confirm("Clear this link’s translations, job history and retry files? Usage records will remain.")) return;
      const values =
        action === "save"
          ? Object.fromEntries(
              Array.from(form.elements)
                .filter((e) => e.name)
                .map((e) => [e.name, e.type === "checkbox" ? e.checked : e.value])
            )
          : undefined;
      status(action === "test" ? "Translating a short sample…" : "Working…");
      const response = await fetch(location.pathname, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ action, id, values })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Sign in again.");
      if (action === "logout") el("signin").hidden = true;
      if (data.url) {
        el("signin").href = data.url;
        el("signin").hidden = false;
        return status("Follow Continue with ChatGPT, then refresh here.");
      }
      if (data.models) {
        el("models").replaceChildren(...data.models.map((name) => new Option(name, name)));
        const input = field(field("backend").value === "api" ? "model" : "codexModel");
        input.focus();
        return status("Catalog loaded. Choose or enter a model, save and test to verify access.");
      }
      if (data.test) return status("Sample translation · " + data.test);
      if (["save", "init", "logout"].includes(action)) fill(data.settings);
      report(data);
      status(action === "save" ? "Saved." : "");
    } catch (error) {
      status(error.message);
    }
  }
  form.onchange = show;
  form.onsubmit = (e) => {
    e.preventDefault();
    call("save");
  };
  document.querySelectorAll("[data-do]").forEach((btn) => (btn.onclick = () => call(btn.dataset.do)));
  show();
  call("init");
})();
