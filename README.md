# OrgrimmarBanden's War Room (WoW Forever BiS)

A zero-build, live-synced **Web BiS Spreadsheet** for **World of Warcraft: Forever** — powered directly by [`github.com/wowsims/forever`](https://github.com/wowsims/forever) presets, items, enchants, and consumables, with a non-destructive guild override layer and one-click `.xlsx` export for Excel / Google Sheets.

## Features
- **BiS Lists & Pre-Raid Alternatives**: Left-sidebar class/spec navigation (all 9 WoW classes, 18 specs, 47+ presets) with **Alt #1 / Alt #2** pre-raid alternatives on every slot, rarity colors, ilvl, stats, enchants, and clickable Boss/Zone sources.
- **Side-by-Side Preset Compare**: Compare Pre-Raid vs. Phase 1 Raid BiS (or alternate builds like Fury vs. Arms, Turret vs. Weave) slot by slot.
- **Personal Checklist + Discord Links**: Check off owned items & enchants in your browser and copy a compact shareable `#spec=...` URL for Discord.
- **Consumables & Raid Prep Dashboard**: Visual spec loadout cards with authentic WoW icons (Core Buffs, Weapon Imbues, Combat Potions & Utility) + interactive **Raid Night Shopping List** calculator, plus a compact 5-column All-Specs Matrix toggle.
- **Boss & Dungeon Loot ("Who Needs This?")**: Flip the sheet by Zone & Boss (Pre-Raid Dungeons, Barrow Deeps, Hyjal Summit, Onyxia's Lair, Crafted/Quest) to see every spec that wants each drop.
- **WoWSims Meta Changelog**: Automatic snapshot diffing (`Before -> After`) plus recent `wowsims/forever` commits so raiders never miss a theorycraft shift.
- **Hidden Officer Mode + One-Click GitHub Publish**: Hidden behind the sidebar lock icon (`Officer Mode`, `#officer`, or `Ctrl+Shift+O`). Officers can edit BiS items, Alt #1/#2, Enchants, Loot Prio, and Notes, then click **Publish to Guild** using a GitHub Fine-Grained Token (`Contents: Read & Write`) to commit directly to `data/overrides.json` and trigger an automatic ~30s site rebuild.
- **One-Click `.xlsx` Export**: Exports a 4-tab Excel workbook (`BiS Lists` with Alt #1 & Alt #2, `Consumables Matrix`, `Boss Loot Cross-Ref`, `WoWSims Changelog`) ready for Excel or Google Sheets.

## Quickstart (Local Preview on Windows)
1. Refresh data from `github.com/wowsims/forever`:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/sync-wowsims.ps1
   ```
2. Start the local server:
   ```powershell
   powershell -ExecutionPolicy Bypass -File start-local.ps1
   ```
3. Open **http://localhost:8080** in your browser.

## 3-Minute Free Guild Deployment (GitHub Pages + Auto-Sync)
1. Push this folder to a new GitHub repository (e.g. `your-guild/wow-forever-bis`).
2. In your GitHub repo, go to **Settings -> Pages -> Source** and select **GitHub Actions**.
3. The included `.github/workflows/sync-wowsims.yml` workflow will:
   - Automatically sync `data/bis-data.json` & `data/changelog.json` from `github.com/wowsims/forever` **every 6 hours** (and on manual trigger via **Actions -> Run workflow**).
   - Merge your `data/overrides.json` cleanly on top.
   - Publish the updated spreadsheet to your guild's public GitHub Pages URL (`https://<user>.github.io/<repo>/`).

## Customizing Guild Overrides
Edit `data/overrides.json` directly (or use the **Officer Override Studio** tab in the app and click **Download overrides.json**) to customize `guildName`, `announcement`, Loot Prio tags, notes, or starter sets for specs that are sparse in WoWSims.
