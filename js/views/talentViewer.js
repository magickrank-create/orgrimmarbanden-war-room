import {
  CLASS_COLORS,
  compareTalentSplits,
  computeTalentSplit,
  escapeHtml,
  iconUrl,
  wowheadTalentDataAttr,
  wowheadTalentUrl,
} from '../constants.js?v=forever13';
import { encodeTalentShareHash, state } from '../state.js?v=forever13';

const MAX_POINTS_PLAYER = 51;
const POINTS_PER_ROW = 5;

function locationKey(row, col) {
  return `${row},${col}`;
}

export function parseTalentsString(trees, talentsString) {
  const treeStrings = String(talentsString || '').split('-');
  return (trees || []).map((tree, treeIdx) => {
    const ts = treeStrings[treeIdx] || '';
    return (tree.talents || []).map((talent, talentIdx) => {
      const ch = ts.charAt(talentIdx);
      const raw = ch >= '0' && ch <= '9' ? Number(ch) : 0;
      return Math.min(talent.maxPoints, Math.max(0, raw));
    });
  });
}

export function serializeTalentsString(points) {
  return points
    .map((tree) => tree.join('').replace(/0+$/g, ''))
    .join('-')
    .replace(/-+$/g, '');
}

export function totalPointsSpent(points) {
  return points.reduce((sum, tree) => sum + tree.reduce((s, v) => s + v, 0), 0);
}

export function treePointTotal(points, treeIdx) {
  return (points[treeIdx] || []).reduce((s, v) => s + v, 0);
}

export function findBrokenTalents(trees, points) {
  return trees.map((tree, treeIdx) => {
    const talents = tree.talents || [];
    const treePoints = points[treeIdx] || [];
    const idxByLoc = new Map(talents.map((t, idx) => [locationKey(t.row, t.col), idx]));
    const broken = talents.map(() => false);
    const decided = talents.map(() => false);
    let activeAbove = 0;

    const decide = (idx) => {
      if (decided[idx]) return broken[idx];
      decided[idx] = true;
      if (!treePoints[idx]) return false;
      const talent = talents[idx];
      const pIdx = talent.prereq ? idxByLoc.get(locationKey(talent.prereq.row, talent.prereq.col)) : undefined;
      broken[idx] =
        activeAbove < talent.row * POINTS_PER_ROW ||
        (pIdx !== undefined && (decide(pIdx) || treePoints[pIdx] < talents[pIdx].maxPoints));
      return broken[idx];
    };

    let row = 0;
    let rowActive = 0;
    talents.forEach((talent, idx) => {
      if (talent.row !== row) {
        activeAbove += rowActive;
        rowActive = 0;
        row = talent.row;
      }
      if (!decide(idx)) rowActive += treePoints[idx] || 0;
    });
    return broken;
  });
}

export function withTalentPoints(points, treeIdx, talentIdx, newPoints) {
  return points.map((tree, ti) => (ti === treeIdx ? tree.map((val, idx) => (idx === talentIdx ? newPoints : val)) : tree));
}

export function withTreeCleared(points, treeIdx) {
  return points.map((tree, ti) => (ti === treeIdx ? tree.map(() => 0) : tree));
}

export function canSetPoints(trees, points, treeIdx, talentIdx, newPoints) {
  const talent = trees[treeIdx]?.talents?.[talentIdx];
  if (!talent) return false;
  if (newPoints < 0 || newPoints > talent.maxPoints) return false;
  const oldPoints = points[treeIdx][talentIdx] || 0;
  if (newPoints <= oldPoints) return true;
  if (totalPointsSpent(points) + (newPoints - oldPoints) > MAX_POINTS_PLAYER) return false;
  const nextPoints = withTalentPoints(points, treeIdx, talentIdx, newPoints);
  return !findBrokenTalents(trees, nextPoints)[treeIdx][talentIdx];
}

function getSpecBuilds(activeSpec, activePreset) {
  const seen = new Set();
  const list = [];
  for (const t of activeSpec.talents || []) {
    if (!t.talents || seen.has(t.talents)) continue;
    seen.add(t.talents);
    list.push({
      name: t.name,
      talents: t.talents,
      split: t.split || computeTalentSplit(t.talents),
    });
  }
  if (activePreset?.talents && !seen.has(activePreset.talents)) {
    seen.add(activePreset.talents);
    list.unshift({
      name: activePreset.talentName || activePreset.name,
      talents: activePreset.talents,
      split: activePreset.talentSplit || computeTalentSplit(activePreset.talents),
    });
  }
  return list;
}

function buildPrereqSvg(tree, treePoints, brokenRow, rows, cols) {
  const talents = tree.talents || [];
  const idxByLoc = new Map(talents.map((t, idx) => [locationKey(t.row, t.col), idx]));
  const lines = [];

  talents.forEach((child, childIdx) => {
    if (!child.prereq) return;
    const pIdx = idxByLoc.get(locationKey(child.prereq.row, child.prereq.col));
    if (pIdx === undefined) return;
    const parent = talents[pIdx];
    const px = parent.col * 100 + 50;
    const py = parent.row * 100 + 50;
    const cx = child.col * 100 + 50;
    const cy = child.row * 100 + 50;
    const active = (treePoints[pIdx] || 0) >= parent.maxPoints && !brokenRow[pIdx];
    const stroke = active ? '#f59e0b' : '#475569';
    const ptsAttr = (parent.row === child.row || parent.col === child.col)
      ? `${px},${py} ${cx},${cy}`
      : `${px},${py} ${cx},${py} ${cx},${cy}`;
    lines.push(`<polyline points="${ptsAttr}" fill="none" stroke="${stroke}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" opacity="${active ? '0.92' : '0.65'}" />`);

    // Small directional tip just outside the target node icon box
    const arrowOffset = 31;
    let tip = '';
    if (parent.col === child.col && child.row > parent.row) {
      const ty = cy - arrowOffset;
      tip = `${cx},${ty} ${cx - 6},${ty - 9} ${cx + 6},${ty - 9}`;
    } else if (parent.row === child.row && child.col > parent.col) {
      const tx = cx - arrowOffset;
      tip = `${tx},${cy} ${tx - 9},${cy - 6} ${tx - 9},${cy + 6}`;
    } else if (parent.row === child.row && child.col < parent.col) {
      const tx = cx + arrowOffset;
      tip = `${tx},${cy} ${tx + 9},${cy - 6} ${tx + 9},${cy + 6}`;
    } else if (child.row > parent.row) {
      const ty = cy - arrowOffset;
      tip = `${cx},${ty} ${cx - 6},${ty - 9} ${cx + 6},${ty - 9}`;
    }
    if (tip) {
      lines.push(`<polygon points="${tip}" fill="${stroke}" />`);
    }
  });

  if (!lines.length) return '';
  return `<svg class="talent-arrows-svg" viewBox="0 0 ${cols * 100} ${rows * 100}" preserveAspectRatio="none" aria-hidden="true">${lines.join('')}</svg>`;
}

export function renderTalentViewer(container, ctx, activeSpec, activePreset, overlayRaider = null) {
  const classData = state.talentsData?.classes?.[activeSpec.classKey];
  if (!classData?.trees?.length) {
    container.innerHTML = `
      <div class="card">
        <h3>Talent Trees Not Synced Yet</h3>
        <p style="color:var(--text-2);">Run <code class="mono">powershell -ExecutionPolicy Bypass -File scripts/sync-wowsims.ps1</code> to pull WoW Forever's talent trees.</p>
      </div>
    `;
    return;
  }

  const builds = getSpecBuilds(activeSpec, activePreset);
  if (state.talentDraftSpecId !== activeSpec.id) {
    const initStr = activePreset?.talents || builds[0]?.talents || '';
    state.talentDraftSpecId = activeSpec.id;
    state.talentDraftBaseString = initStr;
    state.talentDraftString = initStr;
    state.talentDraftLabel = builds.find((b) => b.talents === initStr)?.name || activePreset?.talentName || activePreset?.name || 'Custom';
    const hdrLbl = document.getElementById('specTalentBuildLabel');
    if (hdrLbl) hdrLbl.textContent = state.talentDraftLabel;
  }

  const trees = classData.trees;
  const rows = classData.rows || 7;
  const cols = classData.cols || 4;
  const points = parseTalentsString(trees, state.talentDraftString);
  const broken = findBrokenTalents(trees, points);
  const totalSpent = totalPointsSpent(points);
  const splitTotals = trees.map((_, idx) => treePointTotal(points, idx));
  const currentSplit = splitTotals.join('/');
  const normalizedDraft = serializeTalentsString(points);
  const normalizedBase = serializeTalentsString(parseTalentsString(trees, state.talentDraftBaseString));
  const isModified = normalizedDraft !== normalizedBase;
  const cColor = CLASS_COLORS[activeSpec.classKey] || '#f59e0b';

  const sameClassRaider = overlayRaider && overlayRaider.classKey === activeSpec.classKey ? overlayRaider : null;
  const armoryCmp = sameClassRaider?.talentSplit ? compareTalentSplits(sameClassRaider.talentSplit, currentSplit) : null;

  const buildPillsHtml = builds.length
    ? builds.map((b) => {
        const bNorm = serializeTalentsString(parseTalentsString(trees, b.talents));
        const isAct = bNorm === normalizedDraft;
        return `
          <button class="pill ${isAct ? 'active' : ''}" data-talent-build="${escapeHtml(b.talents)}" data-talent-label="${escapeHtml(b.name)}" type="button">
            <span>${escapeHtml(b.name)}</span>
            ${b.split ? `<span class="tab-badge mono">${escapeHtml(b.split)}</span>` : ''}
          </button>
        `;
      }).join('')
    : '<span style="color:var(--text-2);font-size:12px;">No saved WoWSims builds for this spec yet — click talents below to plan a custom build.</span>';

  container.innerHTML = `
    <div class="panel panel-pad talent-toolbar">
      <div class="talent-toolbar-top">
        <div class="pill-group">
          <span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--text-2);margin-right:4px;">Talent Presets:</span>
          ${buildPillsHtml}
        </div>
        <div class="talent-summary-actions">
          <span class="talent-points-pill mono" style="border-color:${cColor}55;">
            <strong style="color:${cColor};">${currentSplit}</strong>
            <span style="color:var(--text-2);">(${totalSpent}/${MAX_POINTS_PLAYER} pts)</span>
          </span>
          ${isModified ? '<span class="tag tag-upgrade">Modified</span>' : ''}
          <button class="btn btn-sm" id="resetTalentBuildBtn" type="button" ${!isModified && normalizedBase ? 'disabled' : ''}>Reset Build</button>
          <button class="btn btn-sm" id="clearAllTalentsBtn" type="button" ${totalSpent === 0 ? 'disabled' : ''}>Clear All</button>
        </div>
      </div>

      ${sameClassRaider ? `
        <div class="talent-armory-banner">
          <span>Armory Overlay: <strong style="color:${cColor};">${escapeHtml(sameClassRaider.name)}</strong> (${escapeHtml(sameClassRaider.armorySpec || activeSpec.specName)})</span>
          <span class="mono">Armory Split: <strong>${escapeHtml(sameClassRaider.talentSplit || '—')}</strong></span>
          <span>vs Current View: <strong class="mono">${escapeHtml(currentSplit)}</strong></span>
          ${armoryCmp && armoryCmp.status !== 'unknown' ? `<span class="tag tag-${armoryCmp.status}" title="${escapeHtml(armoryCmp.title)}">${escapeHtml(armoryCmp.label)}</span>` : ''}
        </div>
      ` : ''}
    </div>

    <div class="talent-trees-grid">
      ${trees.map((tree, treeIdx) => {
        const tPts = splitTotals[treeIdx];
        const treePoints = points[treeIdx] || [];
        const treeBroken = broken[treeIdx] || [];
        const activeBuildPoints = totalSpent;
        const nodesHtml = (tree.talents || []).map((t, talentIdx) => {
          const pts = treePoints[talentIdx] || 0;
          const isBroken = !!treeBroken[talentIdx];
          const isMax = pts >= t.maxPoints;
          const canAdd = canSetPoints(trees, points, treeIdx, talentIdx, pts + 1);
          const cls = isBroken
            ? 'talent-broken'
            : isMax
              ? 'talent-max'
              : pts > 0
                ? 'talent-partial'
                : canAdd
                  ? 'talent-avail'
                  : 'talent-locked';
          const displayRank = Math.max(1, pts);
          const whAttr = wowheadTalentDataAttr(t.spellId, displayRank, t.definitionId);
          const whUrl = wowheadTalentUrl(t.spellId, displayRank, t.definitionId);

          return `
            <a
              class="talent-node ${cls}"
              href="${escapeHtml(whUrl)}"
              target="_blank"
              rel="noopener"
              ${whAttr ? `data-wowhead="${escapeHtml(whAttr)}"` : ''}
              data-whtticon="false"
              data-tree-idx="${treeIdx}"
              data-talent-idx="${talentIdx}"
              style="grid-row:${t.row + 1};grid-column:${t.col + 1};"
              aria-label="${escapeHtml(t.name)} (${pts}/${t.maxPoints})"
            >
              <img src="${iconUrl(t.icon)}" alt="${escapeHtml(t.name)}" loading="lazy" onerror="this.src='https://wow.zamimg.com/images/wow/icons/medium/inv_misc_questionmark.jpg'" />
              <span class="talent-rank">${pts}/${t.maxPoints}</span>
            </a>
          `;
        }).join('');

        return `
          <section class="talent-tree-card" data-all-spent="${activeBuildPoints >= MAX_POINTS_PLAYER ? '1' : '0'}">
            <header class="talent-tree-head">
              <div class="talent-tree-title">
                <span class="talent-tree-dot" style="background:${cColor};"></span>
                <strong>${escapeHtml(tree.name)}</strong>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="tab-badge mono">${tPts}</span>
                <button class="icon-btn talent-clear-tree-btn" data-clear-tree="${treeIdx}" type="button" title="Reset ${escapeHtml(tree.name)} tree" ${tPts === 0 ? 'disabled' : ''}>&times;</button>
              </div>
            </header>
            <div class="talent-tree-body" style="background-image:linear-gradient(rgba(10,14,22,0.74), rgba(10,14,22,0.82)), url('${escapeHtml(tree.backgroundUrl || '')}');">
              <div class="talent-grid" style="grid-template-rows:repeat(${rows}, minmax(48px, 1fr));grid-template-columns:repeat(${cols}, minmax(48px, 1fr));">
                ${buildPrereqSvg(tree, treePoints, treeBroken, rows, cols)}
                ${nodesHtml}
              </div>
            </div>
          </section>
        `;
      }).join('')}
    </div>

    <div class="panel panel-pad talent-string-bar">
      <div class="talent-string-left">
        <span style="font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text-2);letter-spacing:0.04em;">Talent String</span>
        <code class="mono talent-string-code">${escapeHtml(normalizedDraft || '(empty)')}</code>
      </div>
      <div class="pill-group">
        <span class="talent-hint">Left-click +1 · Right-click -1 · Ctrl/Shift+Click opens Wowhead</span>
        <button class="btn btn-sm btn-primary" id="copyCurrentTalentBtn" type="button">Copy Talent String</button>
        <button class="btn btn-sm" id="shareTalentBuildBtn" type="button">Share Build Link</button>
        <a class="btn btn-sm" href="${escapeHtml(activeSpec.wowsimsUrl)}" target="_blank" rel="noopener">Open in WoWSims &#8599;</a>
      </div>
    </div>
  `;

  const updateAndRerender = (nextStr, nextLabel = null) => {
    state.talentDraftString = nextStr;
    if (nextLabel !== null) {
      state.talentDraftLabel = nextLabel;
      const hdrLbl = document.getElementById('specTalentBuildLabel');
      if (hdrLbl) hdrLbl.textContent = nextLabel || 'Custom';
    }
    renderTalentViewer(container, ctx, activeSpec, activePreset, overlayRaider);
    window.$WowheadPower?.refreshLinks?.();
  };

  container.querySelectorAll('[data-talent-build]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const str = btn.dataset.talentBuild || '';
      state.talentDraftBaseString = str;
      updateAndRerender(str, btn.dataset.talentLabel || '');
    });
  });

  container.querySelector('#resetTalentBuildBtn')?.addEventListener('click', () => {
    updateAndRerender(state.talentDraftBaseString || '', state.talentDraftLabel);
  });

  container.querySelector('#clearAllTalentsBtn')?.addEventListener('click', () => {
    updateAndRerender('');
  });

  container.querySelectorAll('[data-clear-tree]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tIdx = Number(btn.dataset.clearTree);
      const next = serializeTalentsString(withTreeCleared(points, tIdx));
      updateAndRerender(next);
    });
  });

  container.querySelectorAll('.talent-node').forEach((nodeEl) => {
    nodeEl.addEventListener('click', (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
      e.preventDefault();
      const ti = Number(nodeEl.dataset.treeIdx);
      const idx = Number(nodeEl.dataset.talentIdx);
      const cur = points[ti]?.[idx] || 0;
      const maxP = trees[ti]?.talents?.[idx]?.maxPoints || 1;
      if (cur < maxP && canSetPoints(trees, points, ti, idx, cur + 1)) {
        updateAndRerender(serializeTalentsString(withTalentPoints(points, ti, idx, cur + 1)));
      }
    });

    nodeEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const ti = Number(nodeEl.dataset.treeIdx);
      const idx = Number(nodeEl.dataset.talentIdx);
      const cur = points[ti]?.[idx] || 0;
      if (cur > 0) {
        updateAndRerender(serializeTalentsString(withTalentPoints(points, ti, idx, cur - 1)));
      }
    });
  });

  container.querySelector('#copyCurrentTalentBtn')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(normalizedDraft || '');
    ctx.toast('Talent string copied to clipboard!');
  });

  container.querySelector('#shareTalentBuildBtn')?.addEventListener('click', () => {
    const url = encodeTalentShareHash(activeSpec.id, activePreset?.id || '', normalizedDraft || '');
    navigator.clipboard?.writeText(url);
    ctx.toast('Talent build link copied! Paste it in Discord.');
  });

  window.$WowheadPower?.refreshLinks?.();
}
