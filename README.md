<div align="center">

<img src="public/icon.svg" width="88" alt="Couch Remote icon" />

# Couch Remote

**Turn your phone into a remote for your computer.** Play, pause, seek and change the volume from the couch: no app to install, no account, no cloud.

[![CI](https://github.com/ahmadabdullahcse/couch-remote/actions/workflows/ci.yml/badge.svg)](https://github.com/ahmadabdullahcse/couch-remote/actions/workflows/ci.yml)
![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white)
![macOS](https://img.shields.io/badge/macOS-supported-555?logo=apple)
![Windows](https://img.shields.io/badge/Windows-supported-0078d4?logo=windows)
![Linux](https://img.shields.io/badge/Linux-experimental-f5c211?logo=linux&logoColor=black)
![License: MIT](https://img.shields.io/badge/license-MIT-green)

<br />
<img width="280" alt="Couch Remote running on a phone: big play/pause button, seek, volume and track controls" src="https://github.com/user-attachments/assets/d11bf98d-d894-4acb-a82f-f52ef1923cc2" />

</div>

## Why

You're lying in bed watching a movie on your laptop through the speakers. To pause it, you have to get up and walk to the keyboard. Earbuds have a pause button, but speakers don't.

Couch Remote runs a tiny server on your computer. Scan a QR code with your phone and you have a remote.

## Features

- ⏯️ **Play / pause** with the system media key, so it works with whatever is playing (YouTube, Netflix, VLC, IINA, Spotify, Apple Music, QuickTime…) even when that window isn't in front
- ⏪ **Seek** back and forward
- 🔊 **Volume** slider, step buttons and mute
- ⏭️ **Previous / next track**
- 📱 **Nothing to install on the phone**: it's a web app you can add to your home screen
- 🔒 **Paired with a QR code**: other people on your Wi-Fi can't control your computer
- 💻 **macOS, Windows and Linux**

## Quick start

You need [Node.js](https://nodejs.org) 20.9 or newer on the computer.

```bash
git clone https://github.com/ahmadabdullahcse/couch-remote.git
cd couch-remote
```

Then double-click the launcher for your system:

| System  | Launcher             |
| ------- | -------------------- |
| macOS   | `start-mac.command`  |
| Windows | `start-windows.bat`  |
| Linux   | `./start-linux.sh`   |

Or run it from a terminal:

```bash
npm run setup   # install + build, once
npm start       # run it
```

A pairing page opens in your browser and a QR code appears in the terminal. **Scan it with your phone's camera** (phone and computer on the same Wi-Fi), then use **Add to Home Screen** so it opens like an app.

### One-time setup on macOS

macOS asks before an app can press keys. The first time you tap play/pause, allow the app you started Couch Remote from (e.g. **Terminal**) in **System Settings → Privacy & Security → Accessibility**, then restart Couch Remote. Volume works without this.

### Linux

Works out of the box on most desktops: media controls talk to players (YouTube in Chrome or Firefox, Spotify, VLC…) through `playerctl` if installed, otherwise `gdbus`, and volume uses `pactl` (part of PulseAudio or `pipewire-pulse`). Start Couch Remote from a terminal inside your desktop session, not over SSH or with `sudo`.

## How it works

```mermaid
flowchart LR
  phone["📱 Phone browser<br/>remote UI"] -- "Wi-Fi · POST /api/action<br/>+ pairing token" --> server["server.mjs<br/>Next.js on your LAN"]
  server --> control["src/lib/control.ts"]
  control -- macOS --> mac["drivers/mac-keys.swift (keys)<br/>drivers/mac.js (volume)"]
  control -- Windows --> win["drivers/windows.ps1<br/>(PowerShell + C#)"]
  control -- Linux --> linux["playerctl + pactl"]
```

- **macOS:** a tiny Swift helper, built automatically on first start, posts real media-key events (JavaScript for Automation can't: macOS silently drops them). A JXA script reads and sets the volume.
- **Windows:** one long-running PowerShell process uses `user32` media keys and the Core Audio API for exact volume.
- **Pairing:** on first run the server makes a random key and saves it in `.couch-remote.json`. The QR code carries it, the phone stores it, and every API call must include it. Requests from the computer itself are always allowed. Run `node server.mjs --new-token` to unpair every phone.

## Project structure

```
server.mjs                 custom Next.js server: LAN binding, pairing, terminal QR
lan.mjs                    picks the Wi-Fi address that goes into the QR code
drivers/mac-keys.swift     macOS media keys (native, built on first start)
drivers/mac.js             macOS volume (JXA)
drivers/windows.ps1        Windows driver (PowerShell + C#)
src/lib/control.ts         picks the driver for the current OS
src/lib/auth.ts            pairing-token check
src/app/api/*/route.ts     status, action and pairing endpoints
src/components/remote.tsx  phone remote UI
src/components/pairing.tsx desktop pairing page
tests/                     unit, smoke, Windows-driver and Linux end-to-end tests
```

## Options

| Command                         | What it does                       |
| ------------------------------- | ---------------------------------- |
| `PORT=4000 npm start`           | use another port                   |
| `node server.mjs --no-open`     | don't open the pairing page        |
| `node server.mjs --new-token`   | make a new pairing key             |
| `npm run dev`                   | development mode with hot reload   |

## Tests

Every push runs [CI](.github/workflows/ci.yml) on Linux, macOS and Windows:

| Test | What it checks |
| ---- | -------------- |
| `npm test` | unit tests for picking the right network address |
| `npm run test:smoke` | starts the real server: every page and endpoint, and that unpaired devices are refused |
| `tests/windows-driver.ps1` | the Windows driver compiles and answers every command |
| `tests/linux-e2e.sh` | real PulseAudio and a real media player (mpv): presses every button and checks play state, position and volume |

CI can't hear speakers or grant macOS permissions, so before a release also try the buttons on a real computer.

## Troubleshooting

- **Phone can't connect:** make sure both are on the same Wi-Fi, and allow Node.js through your firewall when Windows or macOS asks. Some guest or office networks block devices from seeing each other.
- **Play/pause does nothing on Mac:** grant Accessibility (see above) and restart.
- **Seek does nothing:** seek uses the arrow keys, so the video's window has to be in front.
- **`Failed to load SWC binary for win32/x64`:** Next.js's compiler didn't install or can't be opened. Delete the `node_modules` and `.next` folders and run `start-windows.bat` again. Don't copy `node_modules` from another computer. If it still fails, keep the project outside OneDrive-synced folders (Desktop and Documents often are) and make sure your antivirus isn't blocking files in `node_modules\@next`.

## License

[MIT](LICENSE)
