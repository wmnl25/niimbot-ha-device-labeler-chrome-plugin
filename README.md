# Niimbot Home Assistant Device Labeler

> [!IMPORTANT]
> **This extension is no longer developed. Its successor is [Home Assistant Device Labeler](https://github.com/wmnl25/ha-device-labeler).**
>
> - **No Chrome extension needed:** it is a Home Assistant integration, so it works in any browser and in the companion app.
> - **Many more printers:** it works with the Niimbot and ESC/POS Thermal Printer integrations, for Niimbot, Fichero and other LuckPrinter models, and receipt printers. See the [list of supported and tested printers](https://github.com/wmnl25/ha-device-labeler#supported-printers).
> - **More options:** choose between printers, follow the size of the label roll, and print from automations.
>
> **To switch:** [install the integration](https://github.com/wmnl25/ha-device-labeler#install), then remove this extension in `chrome://extensions`. Your labels with a QR code keep working. If you use the Cloudflare Worker for short links, keep it running and enter its URL and API token in the settings of the integration.
>
> The code and instructions below stay available, but will not get new features or fixes.

Chrome extension that adds a **Print device label** button to Home Assistant device detail pages and prints 30 × 12 mm labels on a D110-compatible Bluetooth label printer.

Project repository: [wmnl25/niimbot-ha-device-labeler-chrome-plugin](https://github.com/wmnl25/niimbot-ha-device-labeler-chrome-plugin)

![Label preview for a Zigbee sensor with an optional QR code, the model ID, manufacturer, and IEEE address](docs/label-preview.png)

*Label preview for a Zigbee2MQTT sensor, with the optional QR code (example link).*

## Features

- Reads the device name, model, manufacturer, MAC address, Zigbee IEEE address, and firmware version from the open Home Assistant device page. Network MAC and Bluetooth addresses are recognized, as are IEEE addresses from ZHA and Zigbee2MQTT devices (read from the device registry already loaded in the Home Assistant frontend, because the page does not display them).
- Shows a label preview before printing.
- Lets you choose which fields appear on the label. Name, MAC, and IEEE address are selected by default; missing values are skipped. Text that does not fit is shortened, and a long model name is replaced by the short model ID when available.
- Optional: a QR code that opens the device page in Home Assistant, with optional self-hosted short links. See [Optional: QR code and short links](#optional-qr-code-and-short-links).
- Prints using Chrome's Web Bluetooth API. The printer is selected by the user in Chrome's Bluetooth chooser.
- Stores label preferences locally and does not send device details to an external service (unless you configure your own optional shortener).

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
- Device information passes from the content script to a local extension page. It is not uploaded or logged remotely. The only exception is the optional shortener: if configured, the device page URL is sent to your own shortener to create a short link.
- The storage permission is used for local label preferences and the authorized Home Assistant origin.
- The browser's Bluetooth chooser controls access to the printer.

## Optional: QR code and short links

Everything above is enough to print text labels. This section is only needed if you also want a QR code on the label. There are two levels:

1. **QR code with the full URL:** enable one setting, no extra setup. See [QR code](#qr-code).
2. **QR code with a short link (recommended):** also deploy a small Cloudflare Worker, for a smaller and easier-to-scan code. See [Short links with a Cloudflare Worker](#short-links-with-a-cloudflare-worker).

### QR code

Enable **QR code to device page** in **Label settings** to print a QR code on the left side of the label. Scanning it opens the Home Assistant device page; you still need to be able to reach Home Assistant and be logged in.

The label is only 12 mm high, so URL length matters:

| QR content | Example | QR size | Module size |
|---|---|---|---|
| Full device URL | `https://ha.example.com/config/devices/device/<32 hex chars>` | 33 × 33 | 2 dots (0.25 mm), hard to scan |
| Short link | `HTTPS://S.EXAMPLE.COM/AB2CD` | 21 × 21 | 4 dots (0.5 mm), easy to scan |

Without a shortener, the full URL is encoded. Short links are upper-cased so the QR code can use alphanumeric mode.

### Short links with a Cloudflare Worker

Skip this if the full-URL QR code scans well enough for you. The [`worker/`](worker/) folder contains a small Cloudflare Worker that stores short codes in Workers KV:

- `GET /<CODE>` redirects to the stored Home Assistant device URL (codes are case-insensitive).
- `POST /api/shorten` with `Authorization: Bearer <API_TOKEN>` and `{"url": "..."}` returns `{"code", "shortUrl"}`. The same device always gets the same code.
- Only device pages (`/config/devices/device/<id>`) on the origins listed in `ALLOWED_ORIGINS` are accepted, so the Worker cannot be used as an open redirect.

#### Deploy

Requirements: a Cloudflare account with the domain's DNS on Cloudflare, Node.js, and [Wrangler](https://developers.cloudflare.com/workers/wrangler/) (`npm install -g wrangler`, then `wrangler login`). The free Workers plan is sufficient.

> **Pick an unused hostname.** A Worker custom domain takes over the hostname, and Wrangler may replace an existing DNS record for it. Check in the Cloudflare dashboard (**DNS → Records**) that the short hostname is not already used by another service.

```sh
cd worker
cp wrangler.example.toml wrangler.toml      # wrangler.toml is ignored by git
wrangler kv namespace create LINKS          # put the returned id in wrangler.toml
# In wrangler.toml, set:
#   routes          -> your short hostname, e.g. s.example.com
#   ALLOWED_ORIGINS -> your Home Assistant URL(s), e.g. https://ha.example.com
wrangler deploy

# Create the API token and store a local copy (.dev.vars is ignored by git).
# Cloudflare does not show secrets again after they are set.
umask 077
TOKEN=$(openssl rand -base64 32)
printf 'API_TOKEN=%s\n' "$TOKEN" > .dev.vars
printf '%s' "$TOKEN" | wrangler secret put API_TOKEN
```

If the hostname is protected by Cloudflare Access, add a **Bypass** policy for it: phones scanning a label must reach the redirect without logging in. `/api/shorten` stays protected by the API token, and Home Assistant itself still requires login.

#### Test

```sh
TOKEN=$(sed -n 's/^API_TOKEN=//p' .dev.vars)
curl -X POST https://s.example.com/api/shorten \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"url":"https://ha.example.com/config/devices/device/<device id>"}'
# -> {"code":"AB2CD","shortUrl":"https://s.example.com/AB2CD",...}
curl -I https://s.example.com/AB2CD        # -> 302 to the device page
```

For local development, `wrangler dev` uses the token in `.dev.vars` and a local KV store.

#### Configure the extension

Open the extension's **Label settings**, enter the shortener URL (for example `https://s.example.com`) and the API token, and select **Save**. Chrome asks for permission to contact that host. Then enable **QR code to device page** and save the label settings.

To copy the token to the clipboard on macOS without displaying it:

```sh
sed -n 's/^API_TOKEN=//p' worker/.dev.vars | tr -d '\n' | pbcopy
```

To rotate the token, repeat the token step above and enter the new token in the extension. Changing the shortener URL clears the extension's cached short links; existing codes keep working as long as the KV namespace is kept.

## Licensing

The project is licensed under the MIT License; see [`LICENSE`](LICENSE). The third-party license texts of the bundled printer library and QR code generator are included in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
