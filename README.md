# Homelab Dashboard

[![CI](https://github.com/Oxva-ai/homelab-dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/Oxva-ai/homelab-dashboard/actions/workflows/ci.yml)

A clean, self-hosted home server dashboard that puts your apps, live CPU/RAM/drive health, and media pipeline in one place — plus standalone scripts to verify your backups actually work.

![Homelab Dashboard Overview](docs/screenshots/overview.png)
*Overview — All screenshots use fictional sample data.*

<details>
<summary>More screenshots: Hardware & Storage · Services & Uptime</summary>

![Hardware and Storage](docs/screenshots/storage.png)
*Storage & Hardware — SMART drive health, CPU, temperatures, and disk I/O charts (sample data).*

![Services and Uptime](docs/screenshots/services.png)
*Services & Uptime — Uptime Kuma monitor heartbeats, VPN status, and AdGuard filtering (sample data).*

</details>

---

## What this gives you

- **One tidy home screen for your apps:** Launch Jellyfin, Immich, Syncthing, Vaultwarden, Seerr, Radarr, Sonarr, qBittorrent, and more from one page, grouped cleanly into *Daily Apps*, *Media*, and *Cloud & System*.
- **Live server & drive health:** See CPU load, memory use, network traffic, drive space, and temperatures at a glance without SSHing into your server.
- **End-to-end media status:** Follow requests from *Requested → Downloading → Imported → Ready in Jellyfin*, plus search your library and check upcoming releases.
- **Optional verified SQLite backups:** Includes standalone Python tools in [`ops/`](ops/README.md) that snapshot live databases, check SHA-256 hashes, and test restoring containers offline.

---

## Quick Start (3 Steps)

You only need **Docker** and **Docker Compose** installed on your server.

**1. Download the starter kit and create your config file:**
```sh
git clone https://github.com/Oxva-ai/homelab-dashboard.git
cd homelab-dashboard
cp .env.example .env
```

**2. Customize `.env` (optional for a first test):**
Open `.env` and update your server's IP address and the browser links you use to open your apps.

**3. Build and start the dashboard:**
```sh
docker compose -f compose.example.yaml up -d --build
```

Then open **`http://localhost:3000`** (or **`http://<your-server-ip>:3000`**) in your browser.

---

## Connecting Your Apps (Optional — Use Only What You Have)

You do **not** need every integration configured. Start with `.env`, then copy any of the 3 small templates in `examples/` when you want to wire up API keys:

| File | What it connects | Where to find keys |
| :--- | :--- | :--- |
| [`examples/services.example.yaml`](examples/services.example.yaml) | Jellyfin, Seerr, Radarr, Sonarr, Prowlarr, qBittorrent, AdGuard Home, Gluetun | Inside each app's Settings → API / Web UI |
| [`examples/cloud-tokens.example.json`](examples/cloud-tokens.example.json) | Immich, Syncthing, Bazarr live stats | Account Settings / Actions → Settings |
| [`examples/gluetun.example.toml`](examples/gluetun.example.toml) | Gluetun VPN status (if not in `services.yaml`) | Your Gluetun HTTP control config |

To go live with your own keys, copy those files to a private folder with `chmod 600` and point the `:ro` volume lines in [`compose.example.yaml`](compose.example.yaml) at them. For hardware graphs, run [Glances](https://nicolargo.github.io/glances/) (`v4` API) on your host.

---

## Beginner FAQ

<details>
<summary><strong>Do I need all of these apps installed?</strong></summary>

No. Every app is optional. If you don't run Immich, Bazarr, AdGuard, or Gluetun, the dashboard keeps working and simply skips or marks those widgets as **Unavailable** without crashing.

</details>

<details>
<summary><strong>What hardware or OS does this work on?</strong></summary>

Any Linux server or mini-PC running **Docker** (x86_64 or ARM, such as Debian, Ubuntu, Unraid, TrueNAS, or Proxmox LXC/VMs). The backup tools in `ops/` run on standard Python 3 on Linux with no extra pip packages required.

</details>

<details>
<summary><strong>Are my API keys and passwords safe?</strong></summary>

Yes. Your secrets stay inside the backend container via **read-only (`:ro`)** file mounts — they are never sent to your browser or bundled into the frontend JavaScript. The container also drops all Linux capabilities (`cap_drop: ALL`) and uses a read-only Docker socket proxy (`POST=0`), so the dashboard cannot start, stop, or modify your other containers.

</details>

<details>
<summary><strong>Why do some cards say "Unavailable" after I start it?</strong></summary>

Out of the box, [`compose.example.yaml`](compose.example.yaml) mounts the placeholder files from `examples/` so the container boots safely on the first try. Replace the `REPLACE_WITH_...` values in your private copy of those files (and mount your host drives/Uptime Kuma database if desired), then recreate the container with `docker compose -f compose.example.yaml up -d`.

</details>

<details>
<summary><strong>Can I use the backup scripts without the dashboard?</strong></summary>

Yes! Everything inside [`ops/`](ops/README.md) works completely on its own. You can use `backup_appdata.py`, `backup_integrity.py`, and `rehearse_restore.py` with cron or systemd even if you never run the web UI.

</details>

<details>
<summary><strong>How do I hide sections I don't need?</strong></summary>

Open the **Settings** tab in the dashboard sidebar to toggle overview sections (*Hardware metrics*, *Quick launch & live activity*, *Recently added media*) on or off — your choices are saved in your browser.

</details>

<details>
<summary><strong>How do I update it later?</strong></summary>

```sh
git pull
docker compose -f compose.example.yaml up -d --build
```
Your saved SQLite telemetry database sits in the `dashboard-state` Docker volume, so updates keep your history intact.

</details>

---

## Backup & Restore Tools

See [**ops/README.md**](ops/README.md) for instructions on running online WAL-safe SQLite backups, SHA-256 verification, isolated container restore tests, and example `systemd` timers.

## License

MIT — see [LICENSE](LICENSE).
