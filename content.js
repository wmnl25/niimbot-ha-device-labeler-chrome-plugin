(() => {
  const BUTTON_ID = "niimbot-ha-labeler-button";
  const DEVICE_PATH = /\/config\/devices\/device\/[^/?#]+/;
  let lastUrl = location.href;

  function walkRoots(root, visit) {
    visit(root);
    for (const element of root.querySelectorAll("*")) {
      if (element.shadowRoot) walkRoots(element.shadowRoot, visit);
    }
  }

  function findAll(selector) {
    const found = [];
    walkRoots(document, (root) => found.push(...root.querySelectorAll(selector)));
    return found;
  }

  function firstText(selector) {
    return findAll(selector)
      .map((element) => element.textContent.trim())
      .find(Boolean) || "";
  }

  function extractDevice() {
    const headers = findAll('slot[name="header"]')
      .map((slot) => slot.textContent.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    const name = headers.find((text) => !/^device info$/i.test(text)) ||
      firstText("h1") || document.title.replace(/\s*[-|].*$/, "").trim();
    const model = firstText(".model");
    const manufacturerText = firstText(".manuf");
    const manufacturer = manufacturerText.replace(/^by\s+/i, "").trim();

    const MAC_PATTERN = /(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}/i;
    const normalize = (value) => value?.match(MAC_PATTERN)?.[0]
      .replace(/-/g, ":").toUpperCase() || "";

    let mac = "";
    let firmware = "";
    // Network devices link to the DHCP/network page with ?mac_address=,
    // Bluetooth devices link to the advertisement monitor with ?address=.
    for (const anchor of findAll('a[href*="mac_address="], a[href*="bluetooth"][href*="address="]')) {
      const href = anchor.getAttribute("href") || "";
      try {
        const params = new URL(href, location.origin).searchParams;
        mac = normalize(params.get("mac_address") || params.get("address"));
      } catch {
        // Fall back to the visible anchor text below.
      }
      mac ||= normalize(anchor.textContent);
      if (mac) break;
    }

    for (const entry of findAll(".extra-info")) {
      const text = entry.textContent.replace(/\s+/g, " ").trim();
      const firmwareMatch = text.match(/Firmware:\s*(.+)$/i);
      if (firmwareMatch) firmware = firmwareMatch[1].trim();
      const macMatch = text.match(/(?:MAC|Bluetooth):\s*((?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2})/i);
      if (!mac && macMatch) mac = normalize(macMatch[1]);
    }

    const deviceId = location.pathname.match(/\/config\/devices\/device\/([^/?#]+)/)?.[1] || "";

    return {
      name: name.replace(/\s+/g, " ").trim(),
      model,
      manufacturer,
      mac,
      firmware,
      deviceId,
      url: deviceId ? `${location.origin}/config/devices/device/${deviceId}` : ""
    };
  }

  function addButton() {
    const onDevicePage = DEVICE_PATH.test(location.pathname);
    let button = document.getElementById(BUTTON_ID);
    if (!onDevicePage) {
      button?.remove();
      return;
    }
    if (button || !document.body) return;

    button = document.createElement("button");
    button.id = BUTTON_ID;
    button.type = "button";
    button.textContent = "Print device label";
    button.addEventListener("click", async () => {
      button.disabled = true;
      button.textContent = "Opening labeler…";
      try {
        const response = await chrome.runtime.sendMessage({
          type: "OPEN_LABELER",
          device: extractDevice()
        });
        if (!response?.ok) throw new Error(response?.error || "Could not open the labeler");
        button.disabled = false;
        button.textContent = "Print device label";
      } catch (error) {
        button.textContent = "Could not open labeler";
        console.error("Niimbot HA Labeler:", error);
        setTimeout(() => {
          if (button.isConnected) {
            button.disabled = false;
            button.textContent = "Print device label";
          }
        }, 1800);
      }
    });
    document.body.append(button);
  }

  chrome.storage.local.get("authorizedOrigin").then(({ authorizedOrigin }) => {
    // Chrome host permissions do not distinguish ports; enforce the configured origin here.
    if (!authorizedOrigin || location.origin !== authorizedOrigin) return;
    const observer = new MutationObserver(addButton);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    setInterval(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        addButton();
      }
    }, 500);
    addButton();
  }).catch((error) => console.error("Niimbot HA Labeler permission check failed:", error));
})();
