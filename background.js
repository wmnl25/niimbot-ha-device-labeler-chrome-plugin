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

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "OPEN_LABELER" || !message.device) return;

  const target = new URL(chrome.runtime.getURL("labeler.html"));
  target.searchParams.set("device", JSON.stringify(message.device));

  chrome.tabs.create({ url: target.toString() })
    .then(() => sendResponse({ ok: true }))
    .catch((error) => sendResponse({ ok: false, error: error.message }));

  return true;
});
