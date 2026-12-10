import { CONSUME_COLUMNS, SLOT_LABELS, SLOT_ORDER } from './constants.js?v=forever13';
import { buildBossLootIndex } from './views/bossLoot.js?v=forever13';

function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadBlob(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function exportWorkbook(data, changelog, toast, roster = null) {
  if (!data?.specs?.length) return;

  const bisRows = [['Class', 'Spec', 'Role', 'Preset', 'Phase', 'Slot', 'BiS Item', 'iLvl', 'Alt #1', 'Alt #2', 'Enchant', 'Source Type', 'Source / Boss / Zone', 'Loot Prio', 'Notes', 'Origin']];
  for (const spec of data.specs) {
    for (const preset of spec.presets) {
      for (const slot of SLOT_ORDER) {
        const sl = preset.slots?.[slot];
        if (!sl?.item) continue;
        bisRows.push([
          spec.className,
          spec.specName,
          spec.role,
          preset.name,
          preset.phase,
          SLOT_LABELS[slot],
          sl.item.name,
          sl.item.ilvl || '',
          sl.alts?.[0]?.name || '',
          sl.alts?.[1]?.name || '',
          sl.enchant?.name || '',
          sl.item.sourceType || '',
          sl.item.sourceText || '',
          sl.lootPrio || '',
          sl.note || '',
          sl.item.origin === 'custom' ? 'Custom' : 'WoWSims',
        ]);
      }
    }
  }

  const consRows = [['Class', 'Spec', 'Role', ...CONSUME_COLUMNS.map((c) => c.label)]];
  for (const spec of data.specs) {
    const c = (Object.keys(spec.defaultConsumables || {}).length ? spec.defaultConsumables : spec.presets?.[0]?.consumables) || {};
    consRows.push([
      spec.className,
      spec.specName,
      spec.role,
      ...CONSUME_COLUMNS.map((col) => {
        const val = c[col.key];
        if (!val) return '';
        return Array.isArray(val) ? val.map((x) => x.name).join(', ') : val.name;
      }),
    ]);
  }

  const lootEntries = buildBossLootIndex(data, 'All');
  const lootRows = [['Source Type', 'Zone', 'Boss / Origin', 'Item', 'Slot', 'iLvl', 'Demand Count', 'Specs Wanting']];
  for (const e of lootEntries) {
    lootRows.push([
      e.zoneType,
      e.zoneName,
      e.bossName || e.item.sourceText || '',
      e.item.name,
      SLOT_LABELS[e.slot],
      e.item.ilvl || '',
      e.wanters.length,
      e.wanters.map((w) => `${w.className} ${w.specName} (${w.presetName})`).join('; '),
    ]);
  }

  const logRows = [['Timestamp', 'Commit', 'Summary', 'Spec', 'Preset', 'Slot', 'Before', 'After']];
  for (const entry of changelog?.entries || []) {
    if (entry.changes?.length) {
      for (const ch of entry.changes) {
        logRows.push([entry.timestamp, entry.commitSha, entry.summary, ch.specId, ch.preset, SLOT_LABELS[ch.slot] || ch.slot, ch.before, ch.after]);
      }
    } else {
      logRows.push([entry.timestamp, entry.commitSha, entry.summary, '', '', '', '', '']);
    }
  }

  if (window.XLSX) {
    const wb = window.XLSX.utils.book_new();
    const sheets = [
      ['BiS Lists', bisRows],
      ['Consumables Matrix', consRows],
      ['Boss Loot Cross-Ref', lootRows],
      ['WoWSims Changelog', logRows],
    ];
    if (roster?.raiders?.length) {
      const rosterRows = [['Name', 'Level', 'Race', 'Class', 'Armory Spec', 'Mapped Spec', 'Rank', 'GearScore', 'Avg iLvl', 'BiS Count', 'Alt Count', 'Tracked Slots', 'Enchants Have', 'Enchants Needed', 'Armory URL']];
      for (const r of roster.raiders) {
        rosterRows.push([
          r.name, r.level, r.race, r.className, r.armorySpec || '', r.specId || '', r.rank,
          r.gearscore || '', r.avgIlvl || '', r.readiness?.bisCount ?? '', r.readiness?.altCount ?? '',
          r.readiness?.trackedSlots ?? '', r.readiness?.enchantsHave ?? '', r.readiness?.enchantsNeeded ?? '', r.armoryUrl,
        ]);
      }
      sheets.push(['Guild Roster (55+)', rosterRows]);
    }
    for (const [name, rows] of sheets) {
      const ws = window.XLSX.utils.aoa_to_sheet(rows);
      ws['!autofilter'] = { ref: `A1:${window.XLSX.utils.encode_col(rows[0].length - 1)}${rows.length}` };
      ws['!cols'] = rows[0].map((h, i) => ({
        wch: Math.min(48, Math.max(String(h).length + 4, ...rows.slice(1, 60).map((r) => String(r[i] ?? '').length + 2))),
      }));
      window.XLSX.utils.book_append_sheet(wb, ws, name);
    }
    const dateTag = new Date().toISOString().slice(0, 10);
    window.XLSX.writeFile(wb, `wow-forever-bis-${dateTag}.xlsx`);
    toast('Exported 4-tab Excel workbook (.xlsx) — ready for Excel or Google Sheets!');
  } else {
    const csv = bisRows.map((r) => r.map(csvEscape).join(',')).join('\n');
    downloadBlob('wow-forever-bis.csv', csv, 'text/csv;charset=utf-8');
    toast('Exported BiS CSV (SheetJS CDN unavailable offline).');
  }
}
