(() => {
  "use strict";

  const DEFAULT_SETTINGS = { fields: ["name", "mac"] };
  const FIELD_LABELS = {
    name: "Name",
    model: "Model",
    manufacturer: "Manufacturer",
    mac: "MAC",
    firmware: "Firmware"
  };
  const canvas = document.getElementById("preview");
  const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
  const printButton = document.getElementById("print-button");
  const message = document.getElementById("message");
  const device = readDeviceFromUrl();
  let settings = DEFAULT_SETTINGS;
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

  function drawLabel() {
    canvas.width = 240;
    canvas.height = 96;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const lines = getFieldLines();
    const logoPath = "M12,2L1,11H3V21H21V11H23L12,2M12,4.5L19,10.8V19H5V10.8L12,4.5M12,13.5A1.5,1.5 0 0,0 10.5,15A1.5,1.5 0 0,0 12,16.5A1.5,1.5 0 0,0 13.5,15A1.5,1.5 0 0,0 12,13.5M7.5,12A1.5,1.5 0 0,0 6,13.5A1.5,1.5 0 0,0 7.5,15A1.5,1.5 0 0,0 9,13.5A1.5,1.5 0 0,0 7.5,12M16.5,12A1.5,1.5 0 0,0 15,13.5A1.5,1.5 0 0,0 16.5,15A1.5,1.5 0 0,0 18,13.5A1.5,1.5 0 0,0 16.5,12Z";
    ctx.save();
    ctx.translate(4, 35);
    ctx.scale(1.15, 1.15);
    ctx.fillStyle = "#000";
    ctx.fill(new Path2D(logoPath));
    ctx.restore();

    const textX = 38;
    const maxTextWidth = 194;
    const rowHeight = lines.length ? 78 / lines.length : 78;
    lines.forEach(({ field, value }, index) => {
      const y = 9 + rowHeight * (index + 0.5);
      const fontFamily = field === "mac" ? "monospace" : "sans-serif";
      const weight = field === "name" ? "700" : "400";
      const preferredSizes = [20, 18, 15, 13, 11];
      let size = Math.min(preferredSizes[Math.min(lines.length - 1, preferredSizes.length - 1)], Math.floor(rowHeight * 0.8));
      ctx.fillStyle = "#000";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.font = `${weight} ${size}px ${fontFamily}`;
      while (size > 6 && ctx.measureText(value).width > maxTextWidth) {
        size -= 1;
        ctx.font = `${weight} ${size}px ${fontFamily}`;
      }
      ctx.fillText(value, textX, y, maxTextWidth);
    });

    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < imageData.data.length; i += 4) {
      const brightness = (imageData.data[i] + imageData.data[i + 1] + imageData.data[i + 2]) / 3;
      const thresholded = brightness < 220 ? 0 : 255;
      imageData.data[i] = imageData.data[i + 1] = imageData.data[i + 2] = thresholded;
    }
    ctx.putImageData(imageData, 0, 0);
    document.getElementById("preview-note").textContent = lines.length
      ? `${lines.length} selected field${lines.length === 1 ? "" : "s"}${settings.missingFields ? ` · ${settings.missingFields} selected field(s) unavailable on this device` : ""}`
      : "Choose fields in Label settings to see a preview.";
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
  }

  async function printLabel() {
    const lines = getFieldLines();
    if (!lines.length) return setMessage("No selected label fields have values on this device.", true);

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
      if (areaName === "local" && changes.labelSettings) {
        loadSettings().then(drawLabel).catch((error) => setMessage(error.message, true));
      }
    });
  }
  displayDevice();
  loadSettings().then(drawLabel).catch((error) => setMessage(error.message, true));
})();
