const CONTENT_SCRIPT_ID = "niimbot-ha-device-labeler";

async function restoreSiteScript() {
  const { authorizedOrigin } = await chrome.storage.local.get("authorizedOrigin");
  if (!authorizedOrigin) return;
  const url = new URL(authorizedOrigin);
  const matchOrigin = `${url.protocol}//${url.hostname}`;
  const originPattern = `${matchOrigin}/*`;
  const permitted = await chrome.permissions.contains({ origins: [originPattern] });
  if (!permitted) return;

  const matches = [`${matchOrigin}/config/devices/device/*`];
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [CONTENT_SCRIPT_ID] });
  if (existing.some((script) => script.matches?.includes(matches[0]))) return;
  if (existing.length) {
    await chrome.scripting.unregisterContentScripts({ ids: [CONTENT_SCRIPT_ID] });
  }
  await chrome.scripting.registerContentScripts([{
    id: CONTENT_SCRIPT_ID,
    matches,
    js: ["content.js"],
    css: ["content.css"],
    runAt: "document_idle",
    persistAcrossSessions: true
  }]);
}

chrome.runtime.onInstalled.addListener(() => restoreSiteScript().catch(console.error));
chrome.runtime.onStartup.addListener(() => restoreSiteScript().catch(console.error));
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

// Runs in the page's main world: reads the device registry entry that the
// Home Assistant frontend already has loaded. Content scripts cannot see it.
function readRegistryEntry(deviceId) {
  const entry = document.querySelector("home-assistant")?.hass?.devices?.[deviceId];
  if (!entry) return null;
  return {
    connections: Array.isArray(entry.connections) ? entry.connections : [],
    identifiers: Array.isArray(entry.identifiers) ? entry.identifiers : [],
    modelId: entry.model_id || ""
  };
}

function normalizeMac(value) {
  return String(value || "").match(/(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}/i)?.[0]
    .replace(/-/g, ":").toUpperCase() || "";
}

function findIeee({ connections, identifiers }) {
  // ZHA: connection ["zigbee", "a4:c1:38:6c:c4:d1:e2:df"]
  for (const [type, value] of connections) {
    if (type === "zigbee") {
      const hex = String(value).replace(/[^0-9a-f]/gi, "");
      if (hex.length === 16) return `0x${hex.toLowerCase()}`;
    }
  }
  // Zigbee2MQTT: identifier ["mqtt", "zigbee2mqtt_0xa4c1386cc4d1e2df"], other integrations may expose 0x… too.
  for (const [, value] of identifiers) {
    const match = String(value).match(/0x([0-9a-f]{16})(?![0-9a-f])/i);
    if (match) return `0x${match[1].toLowerCase()}`;
  }
  return "";
}

async function enrichDevice(device, tabId) {
  if (!device.deviceId || tabId == null) return device;
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      func: readRegistryEntry,
      args: [device.deviceId]
    });
    const entry = injection?.result;
    if (!entry) return device;
    const enriched = { ...device };
    enriched.ieee ||= findIeee(entry);
    if (!enriched.mac) {
      const connection = entry.connections.find(([type]) => type === "mac" || type === "bluetooth");
      enriched.mac = normalizeMac(connection?.[1]);
    }
    enriched.modelId ||= entry.modelId;
    return enriched;
  } catch (error) {
    console.warn("Could not read the Home Assistant device registry:", error);
    return device;
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "OPEN_LABELER" || !message.device) return;

  enrichDevice(message.device, sender.tab?.id)
    .then((device) => {
      const target = new URL(chrome.runtime.getURL("labeler.html"));
      target.searchParams.set("device", JSON.stringify(device));
      return chrome.tabs.create({ url: target.toString() });
    })
    .then(() => sendResponse({ ok: true }))
    .catch((error) => sendResponse({ ok: false, error: error.message }));

  return true;
});
