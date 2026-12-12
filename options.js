(() => {
  "use strict";

  const DEFAULT_FIELDS = ["name", "mac"];
  const form = document.getElementById("settings-form");
  const message = document.getElementById("settings-message");
  const siteForm = document.getElementById("site-form");
  const siteMessage = document.getElementById("site-message");

  async function registerSite(origin, matchOrigin) {
    const id = "niimbot-ha-device-labeler";
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
    if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [id] });
    await chrome.scripting.registerContentScripts([{
      id,
      matches: [`${matchOrigin}/config/devices/device/*`],
      js: ["content.js"],
      css: ["content.css"],
      runAt: "document_idle",
      persistAcrossSessions: true
    }]);
    await chrome.storage.local.set({ authorizedOrigin: origin });
  }

  async function readSettings() {
    const result = await chrome.storage.local.get("labelSettings");
    const fields = result.labelSettings?.fields;
    return Array.isArray(fields) ? fields : DEFAULT_FIELDS;
  }

  function setFields(fields) {
    for (const input of form.querySelectorAll('input[name="field"]')) {
      input.checked = fields.includes(input.value);
    }
  }

  async function save(fields) {
    await chrome.storage.local.set({ labelSettings: { fields } });
    message.textContent = "Settings saved.";
    message.classList.remove("error");
  }

  siteForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    let origin;
    try {
      const url = new URL(document.getElementById("ha-url").value.trim());
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
        throw new Error("Enter an HTTP or HTTPS Home Assistant URL without credentials.");
      }
      origin = url.origin;
    } catch (error) {
      siteMessage.textContent = error.message || "Enter a valid Home Assistant URL.";
      siteMessage.classList.add("error");
      return;
    }

    try {
      const url = new URL(origin);
      const matchOrigin = `${url.protocol}//${url.hostname}`;
      const granted = await chrome.permissions.request({ origins: [`${matchOrigin}/*`] });
      if (!granted) {
        siteMessage.textContent = "Chrome site permission was not granted.";
        siteMessage.classList.add("error");
        return;
      }
      await registerSite(origin, matchOrigin);
      siteMessage.textContent = `Enabled on ${origin}. Reload its device page if it is already open.`;
      siteMessage.classList.remove("error");
    } catch (error) {
      siteMessage.textContent = error.message || "Could not enable this site.";
      siteMessage.classList.add("error");
    }
  });

  chrome.storage.local.get("authorizedOrigin").then(({ authorizedOrigin }) => {
    if (authorizedOrigin) document.getElementById("ha-url").value = authorizedOrigin;
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const fields = [...form.querySelectorAll('input[name="field"]:checked')]
      .map((input) => input.value);
    if (fields.length === 0) {
      message.textContent = "Select at least one field.";
      message.classList.add("error");
      return;
    }
    try {
      await save(fields);
    } catch (error) {
      message.textContent = error.message || "Could not save settings.";
      message.classList.add("error");
    }
  });

  document.getElementById("defaults-button").addEventListener("click", async () => {
    setFields(DEFAULT_FIELDS);
    await save(DEFAULT_FIELDS);
  });

  readSettings().then(setFields).catch((error) => {
    message.textContent = error.message || "Could not load settings.";
    message.classList.add("error");
  });
})();
