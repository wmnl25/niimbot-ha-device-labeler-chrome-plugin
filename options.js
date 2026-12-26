(() => {
  "use strict";

  const DEFAULT_FIELDS = ["name", "mac", "ieee"];
  const form = document.getElementById("settings-form");
  const message = document.getElementById("settings-message");
  const siteForm = document.getElementById("site-form");
  const siteMessage = document.getElementById("site-message");
  const qrInput = document.getElementById("qr-enabled");
  const shortenerForm = document.getElementById("shortener-form");
  const shortenerMessage = document.getElementById("shortener-message");
  const shortenerUrlInput = document.getElementById("shortener-url");
  const shortenerTokenInput = document.getElementById("shortener-token");

  function show(element, text, isError = false) {
    element.textContent = text;
    element.classList.toggle("error", isError);
  }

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
    return {
      fields: Array.isArray(fields) ? fields : DEFAULT_FIELDS,
      qr: result.labelSettings?.qr === true
    };
  }

  function setForm({ fields, qr }) {
    for (const input of form.querySelectorAll('input[name="field"]')) {
      input.checked = fields.includes(input.value);
    }
    qrInput.checked = qr;
  }

  async function save(settings) {
    await chrome.storage.local.set({ labelSettings: settings });
    const textFields = settings.fields.length;
    show(message, settings.qr && textFields > 2
      ? "Settings saved. With a QR code, more than two text fields will be printed very small."
      : "Settings saved.");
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
      show(siteMessage, error.message || "Enter a valid Home Assistant URL.", true);
      return;
    }

    try {
      const url = new URL(origin);
      const matchOrigin = `${url.protocol}//${url.hostname}`;
      const granted = await chrome.permissions.request({ origins: [`${matchOrigin}/*`] });
      if (!granted) {
        show(siteMessage, "Chrome site permission was not granted.", true);
        return;
      }
      await registerSite(origin, matchOrigin);
      show(siteMessage, `Enabled on ${origin}. Reload its device page if it is already open.`);
    } catch (error) {
      show(siteMessage, error.message || "Could not enable this site.", true);
    }
  });

  shortenerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const rawUrl = shortenerUrlInput.value.trim();
    const token = shortenerTokenInput.value.trim();
    try {
      if (!rawUrl) {
        await chrome.storage.local.remove(["shortener", "shortLinks"]);
        show(shortenerMessage, "Shortener disabled. QR codes will contain the full Home Assistant URL.");
        return;
      }
      const url = new URL(rawUrl);
      if (url.protocol !== "https:" || url.username || url.password) {
        throw new Error("Enter an HTTPS shortener URL without credentials.");
      }
      if (!token) throw new Error("Enter the API token configured on the Worker.");
      const granted = await chrome.permissions.request({ origins: [`${url.origin}/*`] });
      if (!granted) throw new Error("Chrome site permission for the shortener was not granted.");
      await chrome.storage.local.set({ shortener: { baseUrl: url.origin, token } });
      await chrome.storage.local.remove("shortLinks");
      show(shortenerMessage, `Short links will be created via ${url.origin}.`);
    } catch (error) {
      show(shortenerMessage, error.message || "Could not save shortener settings.", true);
    }
  });

  chrome.storage.local.get(["authorizedOrigin", "shortener"]).then(({ authorizedOrigin, shortener }) => {
    if (authorizedOrigin) document.getElementById("ha-url").value = authorizedOrigin;
    if (shortener?.baseUrl) shortenerUrlInput.value = shortener.baseUrl;
    if (shortener?.token) shortenerTokenInput.value = shortener.token;
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const fields = [...form.querySelectorAll('input[name="field"]:checked')]
      .map((input) => input.value);
    if (fields.length === 0) {
      show(message, "Select at least one field.", true);
      return;
    }
    try {
      await save({ fields, qr: qrInput.checked });
    } catch (error) {
      show(message, error.message || "Could not save settings.", true);
    }
  });

  document.getElementById("defaults-button").addEventListener("click", async () => {
    const defaults = { fields: DEFAULT_FIELDS, qr: false };
    setForm(defaults);
    await save(defaults);
  });

  readSettings().then(setForm).catch((error) => {
    show(message, error.message || "Could not load settings.", true);
  });
})();
