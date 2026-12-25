# Niimbot Home Assistant Device Labeler

Chrome extension that adds a **Print device label** button to Home Assistant device detail pages and prints 30 × 12 mm labels on a D110-compatible Bluetooth label printer.

Project repository: [wmnl25/niimbot-ha-device-labeler-chrome-plugin](https://github.com/wmnl25/niimbot-ha-device-labeler-chrome-plugin)

## Features

- Reads the device name, model, manufacturer, MAC address, and firmware version from the open Home Assistant device page. Both network MAC addresses and Bluetooth addresses are recognized.
- Shows a label preview before printing.
- Lets you choose which fields appear on the label. Name and MAC are selected by default; missing values are skipped.
- Prints using Chrome's Web Bluetooth API. The printer is selected by the user in Chrome's Bluetooth chooser.
- Stores label preferences locally and does not send device details to an external service.

## Requirements

- Google Chrome on a desktop platform with Web Bluetooth support.
- A D110-compatible Niimbot printer and 30 × 12 mm labels.
- Home Assistant available at an HTTP or HTTPS URL.

Firefox is not supported: this extension uses Chrome APIs and the browser Bluetooth implementation.

## Install from source

1. Open `chrome://extensions` in Chrome and enable **Developer mode**.
2. Select **Load unpacked** and choose the project folder.
3. Open the extension's **Details** page and choose **Extension options**. Enter the base URL of your Home Assistant instance and grant the requested site permission.
4. Open or reload a Home Assistant device detail page. **Print device label** appears in the lower-right corner.
5. Use **Label settings** to choose printed fields, then select **Connect printer & print** and choose the printer when Chrome prompts.

When the Home Assistant address changes, update the URL and grant permission for the new site. The extension is limited to the configured origin and device-detail page path.

## Privacy and permissions

- Home Assistant site permission is optional and requested only after you enter the URL in the options page. Chrome permissions are scoped by host; the extension also checks the exact configured origin before reading the page.
- Device information passes from the content script to a local extension page. It is not uploaded or logged remotely.
- The storage permission is used for local label preferences and the authorized Home Assistant origin.
- The browser's Bluetooth chooser controls access to the printer.

## Licensing

The project is licensed under the MIT License; see [`LICENSE`](LICENSE). The bundled printer library's third-party license texts are included in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
