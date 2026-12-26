(() => {
  "use strict";

  const DEFAULT_SETTINGS = { fields: ["name", "mac", "ieee"], qr: false };
  const MIN_FONT_SIZE = 9;
  const MONOSPACE_FIELDS = new Set(["mac", "ieee"]);
  const QR_MAX_SIZE = 88;
  const QR_ALPHANUMERIC = /^[0-9A-Z $%*+\-./:]+$/;
  const FIELD_LABELS = {
    name: "Name",
    model: "Model",
    manufacturer: "Manufacturer",
    mac: "MAC",
    ieee: "IEEE",
    firmware: "Firmware"
  };
  const canvas = document.getElementById("preview");
  const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
  const printButton = document.getElementById("print-button");
  const message = document.getElementById("message");
  const device = readDeviceFromUrl();
  let settings = DEFAULT_SETTINGS;
  let qrState = { text: "", source: "", warning: "" };
  let client;

  function readDeviceFromUrl() {
    try {
      const value = new URLSearchParams(location.search).get("device");
      return value ? JSON.parse(value) : null;
    } catch {
      return null;
    }
  }

  function displayDevice() {
    const title = document.getElementById("device-title");
    const details = document.getElementById("device-details");
    if (!device) {
      title.textContent = "No Home Assistant device data";
      details.innerHTML = "";
      setMessage("Open a device page in Home Assistant and use its Print device label button.", true);
      printButton.disabled = true;
      return;
    }
    title.textContent = device.name || "Unnamed device";
    details.replaceChildren();
    for (const field of Object.keys(FIELD_LABELS)) {
      const value = device[field];
      if (!value) continue;
      const wrapper = document.createElement("div");
      wrapper.className = "detail";
      const term = document.createElement("dt");
      term.textContent = FIELD_LABELS[field];
      const description = document.createElement("dd");
      description.textContent = value;
      wrapper.append(term, description);
      details.append(wrapper);
    }
  }

  function getFieldLines() {
    return settings.fields
      .map((field) => ({ field, value: String(device?.[field] || "").trim() }))
      .filter((entry) => entry.value);
  }

  async function createShortLink(url) {
    const { shortener, shortLinks = {} } = await chrome.storage.local.get(["shortener", "shortLinks"]);
    if (!shortener?.baseUrl || !shortener?.token) return null;
    if (shortLinks[url]) return shortLinks[url];

    const response = await fetch(`${shortener.baseUrl}/api/shorten`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${shortener.token}`
      },
      body: JSON.stringify({ url }),
      redirect: "error",
      credentials: "omit"
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.shortUrl) {
      throw new Error(body.error || `Shortener responded with HTTP ${response.status}`);
    }
    await chrome.storage.local.set({ shortLinks: { ...shortLinks, [url]: body.shortUrl } });
    return body.shortUrl;
  }

  function qrTextFor(shortUrl) {
    // Upper-casing lets the QR code use alphanumeric mode. Host names are
    // case-insensitive and the Worker accepts codes in any case.
    const upper = shortUrl.toUpperCase();
    return /^HTTPS?:\/\/[^/]+\/[0-9A-Z]+$/.test(upper) ? upper : shortUrl;
  }

  async function prepareQr() {
    qrState = { text: "", source: "", warning: "" };
    if (!settings.qr) return;
    if (!device?.url) {
      qrState.warning = "QR code skipped: no device URL available.";
      return;
    }
    if (globalThis.chrome?.storage?.local) {
      try {
        const shortUrl = await createShortLink(device.url);
        if (shortUrl) {
          qrState = { text: qrTextFor(shortUrl), source: "short link", warning: "" };
          return;
        }
      } catch (error) {
        qrState.warning = `Short link failed (${error.message}); using the full URL.`;
      }
    }
    qrState.text = device.url;
    qrState.source = "full URL";
  }

  function drawQr(text) {
    const qr = qrcode(0, "L");
    qr.addData(text, QR_ALPHANUMERIC.test(text) ? "Alphanumeric" : "Byte");
    qr.make();
    const count = qr.getModuleCount();
    const moduleSize = Math.max(1, Math.floor(QR_MAX_SIZE / count));
    const size = count * moduleSize;
    const x = 4;
    const y = Math.round((canvas.height - size) / 2);
    ctx.fillStyle = "#000";
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        if (qr.isDark(row, col)) ctx.fillRect(x + col * moduleSize, y + row * moduleSize, moduleSize, moduleSize);
      }
    }
    return { right: x + size, moduleSize, count };
  }

  function drawLogo() {
    const logoPath = "M12,2L1,11H3V21H21V11H23L12,2M12,4.5L19,10.8V19H5V10.8L12,4.5M12,13.5A1.5,1.5 0 0,0 10.5,15A1.5,1.5 0 0,0 12,16.5A1.5,1.5 0 0,0 13.5,15A1.5,1.5 0 0,0 12,13.5M7.5,12A1.5,1.5 0 0,0 6,13.5A1.5,1.5 0 0,0 7.5,15A1.5,1.5 0 0,0 9,13.5A1.5,1.5 0 0,0 7.5,12M16.5,12A1.5,1.5 0 0,0 15,13.5A1.5,1.5 0 0,0 16.5,15A1.5,1.5 0 0,0 18,13.5A1.5,1.5 0 0,0 16.5,12Z";
    ctx.save();
    ctx.translate(4, 35);
    ctx.scale(1.15, 1.15);
    ctx.fillStyle = "#000";
    ctx.fill(new Path2D(logoPath));
    ctx.restore();
  }

  // Shorten text that does not fit at the minimum readable size.
  function fitText(value, maxWidth) {
    if (ctx.measureText(value).width <= maxWidth) return value;
    let text = value;
    while (text.length > 1 && ctx.measureText(`${text}…`).width > maxWidth) text = text.slice(0, -1);
    return `${text.trimEnd()}…`;
  }

  function drawLabel() {
    canvas.width = 240;
    canvas.height = 96;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const lines = getFieldLines();
    let textX = 38;
    let qrInfo = null;
    if (qrState.text) {
      qrInfo = drawQr(qrState.text);
      textX = qrInfo.right + 6;
    } else {
      drawLogo();
    }
    const maxTextWidth = canvas.width - textX - 4;
    const rowHeight = lines.length ? 78 / lines.length : 78;
    lines.forEach(({ field, value }, index) => {
      const y = 9 + rowHeight * (index + 0.5);
      const fontFamily = MONOSPACE_FIELDS.has(field) ? "monospace" : "sans-serif";
      const weight = field === "name" ? "700" : "400";
      const preferredSizes = [20, 18, 15, 13, 11];
      const startSize = Math.min(preferredSizes[Math.min(lines.length - 1, preferredSizes.length - 1)], Math.floor(rowHeight * 0.8));
      ctx.fillStyle = "#000";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";

      // A long model name falls back to the short model ID (e.g. "LYWSD03MMC-z")
      // when it would otherwise be shrunk well below the row's normal size.
      const shortModel = String(device?.modelId || "").trim();
      const candidates = field === "model" && shortModel && shortModel !== value ? [value, shortModel] : [value];
      let text = value;
      let size = startSize;
      for (const [index, candidate] of candidates.entries()) {
        text = candidate;
        size = startSize;
        ctx.font = `${weight} ${size}px ${fontFamily}`;
        while (size > MIN_FONT_SIZE && ctx.measureText(text).width > maxTextWidth) {
          size -= 1;
          ctx.font = `${weight} ${size}px ${fontFamily}`;
        }
        const isLast = index === candidates.length - 1;
        if (isLast || (size >= startSize - 2 && ctx.measureText(text).width <= maxTextWidth)) break;
      }
      ctx.fillText(fitText(text, maxTextWidth), textX, y);
    });

    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < imageData.data.length; i += 4) {
      const brightness = (imageData.data[i] + imageData.data[i + 1] + imageData.data[i + 2]) / 3;
      const thresholded = brightness < 220 ? 0 : 255;
      imageData.data[i] = imageData.data[i + 1] = imageData.data[i + 2] = thresholded;
    }
    ctx.putImageData(imageData, 0, 0);
    const notes = [];
    if (lines.length) {
      notes.push(`${lines.length} selected field${lines.length === 1 ? "" : "s"}`);
      if (settings.missingFields) notes.push(`${settings.missingFields} selected field(s) unavailable on this device`);
    } else {
      notes.push("Choose fields in Label settings to see a preview.");
    }
    if (qrInfo) {
      const mm = (qrInfo.moduleSize * qrInfo.count / 8).toFixed(1);
      notes.push(`QR: ${qrState.source}, ${mm} mm, ${qrInfo.moduleSize} px per module${qrInfo.moduleSize < 3 ? " (small, may be hard to scan)" : ""}`);
    }
    if (qrState.warning) notes.push(qrState.warning);
    document.getElementById("preview-note").textContent = notes.join(" · ");
  }

  function setMessage(text, isError = false) {
    message.textContent = text;
    message.classList.toggle("error", isError);
  }

  async function loadSettings() {
    if (globalThis.chrome?.storage?.local) {
      const stored = await chrome.storage.local.get("labelSettings");
      settings = { ...DEFAULT_SETTINGS, ...(stored.labelSettings || {}) };
    } else {
      try {
        settings = { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem("labelSettings") || "{}") };
      } catch {
        settings = DEFAULT_SETTINGS;
      }
    }
    const available = new Set(Object.keys(FIELD_LABELS).filter((field) => device?.[field]));
    const selected = Array.isArray(settings.fields) ? settings.fields : DEFAULT_SETTINGS.fields;
    settings.fields = selected.filter((field) => Object.hasOwn(FIELD_LABELS, field));
    settings.missingFields = selected.filter((field) => Object.hasOwn(FIELD_LABELS, field) && !available.has(field)).length;
    settings.qr = settings.qr === true;
  }

  let refreshing = Promise.resolve();
  function refresh() {
    printButton.disabled = true;
    refreshing = loadSettings()
      .then(prepareQr)
      .then(drawLabel)
      .catch((error) => setMessage(error.message, true))
      .finally(() => { printButton.disabled = !device; });
    return refreshing;
  }

  async function printLabel() {
    const lines = getFieldLines();
    if (!lines.length) return setMessage("No selected label fields have values on this device.", true);

    printButton.disabled = true;
    await refreshing;
    printButton.disabled = true;
    try {
      if (!client) client = new niimbluelib.NiimbotBluetoothClient();
      if (!client.isConnected()) {
        setMessage("Choose your D110 printer in the Bluetooth prompt…");
        await client.connect();
        document.getElementById("connection-state").textContent = "Connected";
        document.getElementById("connection-state").classList.add("connected");
      }

      setMessage("Printing label…");
      const taskType = client.getPrintTaskType() || "D110";
      const task = client.abstraction.newPrintTask(taskType, {
        labelType: niimbluelib.LabelType.WithGaps,
        density: 3,
        totalPages: 1
      });
      await task.printInit();
      const encodedData = niimbluelib.ImageEncoder.encodeCanvas(canvas, "left");
      await task.printPage(encodedData, 1);
      await task.printEnd();
      setMessage("Label printed successfully.");
    } catch (error) {
      setMessage(error?.message || "Printing failed.", true);
    } finally {
      printButton.disabled = false;
    }
  }

  document.getElementById("close-button").addEventListener("click", () => window.close());
  printButton.addEventListener("click", printLabel);
  if (globalThis.chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === "local" && (changes.labelSettings || changes.shortener)) refresh();
    });
  }
  displayDevice();
  if (device) refresh();
})();
