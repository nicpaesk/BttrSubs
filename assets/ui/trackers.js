(() => {
  const box = document.getElementById("providers");
  const status = document.getElementById("status");
  function add(parent, tag, text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    parent.append(node);
    return node;
  }
  const time = (stamp) => new Date(stamp).toLocaleString();
  const rate = (n, total) => (total ? Math.round((100 * n) / total) + "%" : "—");

  async function send(action, id, values) {
    const response = await fetch(location.pathname, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, id, values })
    });
    if (!response.headers.get("content-type")?.includes("application/json"))
      throw new Error("Open a saved configuration and sign in again, or retry later.");
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Request failed");
    cleanup.hidden = !result.inactive;
    return result.providers;
  }

  function draw(p) {
    const form = document.createElement("form");
    form.id = "t-" + p.id;
    form.autocomplete = "off";
    const section = add(form, "section");
    add(section, "h2", p.name);
    add(section, "p", p.description);
    function field(parent, name, label, type) {
      const row = add(parent, "label");
      const el = add(row, ["textarea", "select"].includes(type) ? type : "input");
      el.name = name;
      if (el.tagName === "INPUT") el.type = type;
      if (type === "checkbox") {
        el.checked = !!p[name];
        row.append(" " + label);
      } else row.prepend(label);
      return el;
    }
    const enable = field(section, "enabled", "Enable " + p.name, "checkbox");
    const inputs = add(section, "div");
    inputs.hidden = !enable.checked;
    enable.onchange = () => {
      inputs.hidden = !enable.checked;
    };
    if (p.sites) {
      const select = field(inputs, "origin", "Approved site", "select");
      p.sites.forEach((site) => add(select, "option", site));
      if (p.origin) select.value = p.origin;
      if (!p.sites.length) add(inputs, "p", "Ask your server operator to set TRACKER_UNIT3D_ORIGINS before enabling.");
    }
    for (const [k, v] of Object.entries(p.fields)) {
      const el = field(inputs, k, v, "password");
      el.autocomplete = "new-password";
      if (p.configured) el.placeholder = "Leave unchanged";
    }
    const priority = field(inputs, "priority", "Priority for equally good matches (−10 to 10)", "number");
    priority.min = -10;
    priority.max = 10;
    priority.value = p.priority;
    const permission = field(inputs, "permission", "I am authorized to automate subtitle retrieval here.", "checkbox");
    permission.checked = p.enabled;
    field(inputs, "retain", "The rules permit private storage. Keep results and subtitle files across restarts.", "checkbox");
    field(
      inputs,
      "ai",
      "I have permission to create and store translations and consent to sending this track’s text to my configured AI backend, including any enabled fallback.",
      "checkbox"
    );
    if (p.stats) {
      const s = p.stats;
      add(
        section,
        "p",
        [
          p.enabled
            ? (p.testRequired ? "Paused · Test connection required" : "") ||
              p.error ||
              (p.expires > Date.now()
                ? (!Object.keys(p.fields).length ? "Reachable" : "Authenticated") + " · local check valid until " + time(p.expires)
                : p.checked
                  ? "Recheck due"
                  : "Not tested")
            : "Disabled · settings saved",
          p.testRequired && p.error ? p.error : "",
          p.until > Date.now() ? "Cooldown until " + time(p.until) : "",
          s.searches +
            " searches · " +
            s.failed +
            " failed · " +
            (s.searches ? Math.round(s.duration / s.searches) + " ms average" : "no timing yet"),
          s.files +
            " downloads · " +
            rate(s.hits, s.hits + s.misses) +
            " cache hits · " +
            rate(s.synced, s.syncs) +
            " of played sync attempts succeeded"
        ]
          .filter(Boolean)
          .join("\n")
      );
    }
    const buttons = add(section, "div");
    buttons.className = "actions";
    const actions = { save: "Save", test: "Test connection", status: "Refresh status", clear: "Clear cache", remove: "Remove account" };
    for (const [action, title] of Object.entries(actions)) {
      if (!p.configured && action !== "save") continue;
      const b = add(buttons, "button", title);
      b.className = "btn";
      b.type = action === "save" ? "submit" : "button";
      if (action === "test" && !p.enabled) b.disabled = true;
      if (action !== "save") b.onclick = () => operate(action);
    }
    form.onsubmit = (event) => {
      event.preventDefault();
      operate("save");
    };
    async function operate(action) {
      if (
        ["clear", "remove"].includes(action) &&
        !confirm(actions[action] + " for " + p.name + "? This invalidates old tracks and removes local cached data and translations.")
      )
        return;
      const values = {};
      for (const input of form.elements) if (input.name) values[input.name] = input.type === "checkbox" ? input.checked : input.value;
      status.textContent = "Working…";
      buttons.inert = true;
      try {
        const updated = await send(action, p.id, action === "save" ? values : undefined);
        form.replaceWith(draw(updated.find((item) => item.id === p.id)));
        status.textContent =
          p.name +
          " · " +
          { save: "Saved", test: "Connection verified", remove: "Removed", clear: "Cache cleared", status: "Updated" }[action];
      } catch (e) {
        status.textContent = e.message;
      } finally {
        buttons.inert = false;
      }
    }
    return form;
  }
  const cleanup = add(box, "button", "Erase inactive provider data");
  cleanup.hidden = true;
  cleanup.className = "btn";
  cleanup.onclick = async () => {
    if (!confirm("Erase saved AvistaZ, CinemaZ and Karagarga credentials, sessions, cached files and translations for this install link?"))
      return;
    cleanup.disabled = true;
    try {
      await send("purge-inactive");
      status.textContent = "Inactive provider data removed.";
    } catch (e) {
      status.textContent = e.message;
    } finally {
      cleanup.disabled = false;
    }
  };
  send("status")
    .then((providers) => providers.forEach((p) => box.append(draw(p))))
    .catch((e) => {
      status.textContent = e.message;
    });
})();
