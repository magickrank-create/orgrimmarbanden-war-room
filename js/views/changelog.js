import { SLOT_LABELS, escapeHtml } from '../constants.js?v=forever12';
import { state } from '../state.js?v=forever12';

export function renderChangelog(root) {
  const log = state.changelog || { entries: [], recentCommits: [] };
  const data = state.data || {};
  const q = state.searchQuery.trim().toLowerCase();

  const entries = (log.entries || []).filter((e) => {
    if (!q) return true;
    const text = `${e.commitSha} ${e.commitMsg} ${e.summary} ${(e.changes || []).map((c) => `${c.specId} ${c.preset} ${c.before} ${c.after}`).join(' ')}`.toLowerCase();
    return text.includes(q);
  });

  const commits = (log.recentCommits || []).filter((c) => {
    if (!q) return true;
    return `${c.sha} ${c.author} ${c.message}`.toLowerCase().includes(q);
  });

  root.innerHTML = `
    <div class="grid-2" style="margin-bottom:14px;">
      <div class="card">
        <h3>WoWSims Sync Health &amp; Provenance</h3>
        <div class="kv-grid">
          <div class="kv-key">Upstream Repo</div>
          <div><a href="${escapeHtml(data.sourceRepo || 'https://github.com/wowsims/forever')}" target="_blank" rel="noopener">github.com/wowsims/forever &#8599;</a></div>
          <div class="kv-key">Synced Commit</div>
          <div><a class="mono" href="${escapeHtml(data.commit?.url || '#')}" target="_blank" rel="noopener">${escapeHtml(data.commit?.short || '—')}</a> — ${escapeHtml(data.commit?.message || '')}</div>
          <div class="kv-key">Synced At</div>
          <div class="mono">${escapeHtml(data.generatedAt || '—')}</div>
          <div class="kv-key">Coverage</div>
          <div><strong>${data.stats?.specCount || 0}</strong> specs · <strong>${data.stats?.presetCount || 0}</strong> presets · <strong>${data.stats?.gearSlotItems || 0}</strong> equipped slots</div>
          <div class="kv-key">Auto-Sync</div>
          <div>Runs automatically every 6 hours via GitHub Actions, or locally with <code class="mono">scripts/sync-wowsims.ps1</code>.</div>
        </div>
      </div>

      <div class="card">
        <h3>Recent Upstream Commits (wowsims/forever)</h3>
        <div style="max-height:220px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;">
          ${commits.map((c) => `
            <div style="display:flex;align-items:baseline;justify-content:space-between;gap:10px;padding:6px 8px;background:var(--bg-0);border:1px solid var(--border);border-radius:6px;">
              <div style="min-width:0;">
                <a class="mono" href="${escapeHtml(c.url)}" target="_blank" rel="noopener">${escapeHtml(c.sha)}</a>
                <span style="margin-left:6px;">${escapeHtml(c.message)}</span>
              </div>
              <span style="color:var(--text-2);font-size:11px;white-space:nowrap;">${escapeHtml(c.author)} · ${escapeHtml((c.date || '').slice(0, 10))}</span>
            </div>
          `).join('') || '<p style="color:var(--text-2)">No commit feed loaded.</p>'}
        </div>
      </div>
    </div>

    <div class="panel panel-pad">
      <h3 style="margin:0 0 10px;font-size:14px;">BiS Snapshot Diff Timeline</h3>
      ${entries.map((e) => `
        <div style="padding:10px 12px;background:var(--bg-0);border:1px solid var(--border);border-radius:8px;margin-bottom:10px;">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;margin-bottom:6px;">
            <div>
              <span class="tag tag-upgrade mono">${escapeHtml(e.commitSha)}</span>
              <strong style="margin-left:8px;">${escapeHtml(e.summary)}</strong>
            </div>
            <span class="mono" style="color:var(--text-2);font-size:11.5px;">${escapeHtml(e.timestamp)}</span>
          </div>
          ${(e.changes || []).length ? `
            <div class="sheet-wrap" style="max-height:320px;">
              <table class="sheet">
                <thead>
                  <tr><th>Spec</th><th>Preset</th><th>Slot</th><th>Before</th><th>After</th></tr>
                </thead>
                <tbody>
                  ${e.changes.map((ch) => `
                    <tr>
                      <td class="mono">${escapeHtml(ch.specId)}</td>
                      <td>${escapeHtml(ch.preset)}</td>
                      <td><span class="slot-badge">${escapeHtml(SLOT_LABELS[ch.slot] || ch.slot)}</span></td>
                      <td style="color:#fca5a5;">${escapeHtml(ch.before)}</td>
                      <td style="color:#86efac;font-weight:600;">${escapeHtml(ch.after)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          ` : '<div style="color:var(--text-2);font-size:12px;">Baseline snapshot recorded. Future syncs will list every item, enchant, and preset diff here.</div>'}
        </div>
      `).join('') || '<p style="color:var(--text-2)">No changelog entries yet.</p>'}
    </div>
  `;
}
