(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safe = value => { try { const url = new URL(value); return url.protocol === 'https:' ? esc(url.href) : '#'; } catch { return '#'; } };
  const rub = value => '₽' + Math.round(value).toLocaleString();
  const names = { regular: 'PvP / regular', pve: 'PvE', 'pvp-season': 'Seasonal PvP' };
  const fields = ['Mode', 'Trader', 'Level', 'Sale', 'Minimum', 'Order', 'Budget', 'CostBasis', 'Flea', 'Intelligence', 'Management', 'Unlocks'];
  let getScope = () => '', getCompleted = () => new Set(), mounted = false, opened = false;
  let entry = null, mode = 'regular', kind = '', loading = false, busy = false, error = '', storageWarning = '';
  let epoch = 0, controller, timer, lastAttempt = 0, limit = 30;

  function cache(mode, value) {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('raid-ledger-barter-profits', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('modes');
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(Error('Cache is busy'));
      req.onsuccess = () => {
        const db = req.result, tx = db.transaction('modes', value ? 'readwrite' : 'readonly');
        const op = value ? tx.objectStore('modes').put(value, mode) : tx.objectStore('modes').get(mode);
        let result;
        op.onsuccess = () => { result = op.result; };
        tx.oncomplete = () => { db.close(); resolve(result); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
    });
  }
  function selectedMode() {
    if ($('profitMode').value !== 'auto') return $('profitMode').value;
    const scope = getScope();
    return scope.startsWith('pve:') ? 'pve' : scope.startsWith('seasonal:') ? 'pvp-season' : 'regular';
  }
  const number = (id, max) => Math.min(max, Math.max(0, Number($(id).value) || 0));
  function filters() {
    return {
      completed: getCompleted(), query: $('profitSearch').value,
      trader: $('profitTrader').value, level: Number($('profitLevel').value), sale: $('profitSale').value,
      minimum: number('profitMinimum', 1e9), order: $('profitOrder').value, budget: number('profitBudget', 1e9),
      costBasis: $('profitCostBasis').value, flea: $('profitFlea').checked,
      intelligence: Number($('profitIntelligence').value), management: number('profitManagement', 51), unlocks: $('profitUnlocks').value
    };
  }
  function savePrefs() {
    try { localStorage.setItem('raid-ledger-profit-prefs-v1', JSON.stringify(Object.fromEntries(fields.map(field => [field, field === 'Flea' ? $('profit' + field).checked : $('profit' + field).value])))); } catch { /* Filters still work without storage. */ }
  }
  function restorePrefs() {
    try {
      const values = JSON.parse(localStorage.getItem('raid-ledger-profit-prefs-v1') || '{}');
      for (const field of fields) {
        const input = $('profit' + field), value = values[field];
        if (field === 'Flea') { if (typeof value === 'boolean') input.checked = value; }
        else if (input.tagName === 'SELECT') { if ([...input.options].some(option => option.value === value)) input.value = value; }
        else if (Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= Number(input.max)) input.value = value;
      }
    } catch { /* Use defaults if the preference record is invalid. */ }
  }
  const link = (item, label) => `<a href="${safe(item?.wiki)}" target="_blank" rel="noopener">${esc(label || item?.name)} ↗</a>`;
  function card(row) {
    return `<article class="profit-card">
      <div class="profit-card-top"><div class="profit-reward">${row.reward.icon ? `<img src="${safe(row.reward.icon)}" alt="" loading="lazy" onerror="this.hidden=true">` : ''}<div><h3>${link(row.reward, (row.rewardCount > 1 ? row.rewardCount + ' × ' : '') + row.reward.name)}</h3><p>${esc(row.traderName)} · LL${row.level}${row.limit != null ? ' · Limit ' + esc(row.limit) + ' per reset' : ''}</p></div></div><div class="profit-gain"><strong>+${rub(row.profit)}</strong><small>${row.roi.toFixed(1)}% return · per exchange</small></div></div>
      ${row.quest ? `<div class="profit-unlock ${row.locked ? 'locked' : ''}">${row.locked ? 'Quest required' : 'Quest completed'} · ${row.questDetails ? link(row.questDetails) : 'Unidentified quest unlock'}</div>` : ''}
      <div class="profit-totals"><div><small>Buy ingredients</small><b>${rub(row.cost)}</b></div><span>→</span><div><small>Net sale · ${esc(row.source)}</small><b>${rub(row.net)}</b></div></div>
      <details><summary>Ingredients &amp; sale breakdown <span>${row.inputs.length} ingredient${row.inputs.length === 1 ? '' : 's'}</span></summary><div class="profit-breakdown">${row.inputs.map(input => `<div class="profit-ingredient"><div><b>${input.count} × ${link(input.details)}</b><small>${rub(input.buy.price)} each · ${esc(input.buy.source)}${input.buy.level ? ' LL' + input.buy.level : ''}${input.attributes.minLevel ? ' · minimum item level ' + esc(input.attributes.minLevel) : ''}</small></div><strong>${rub(input.count * input.buy.price)}</strong></div>`).join('')}<div class="profit-sale"><p>${row.unpack ? `Unpack and sell ${row.saleCount} × ${esc(row.saleItem.name)}` : `Sell ${row.saleCount} × ${esc(row.saleItem.name)}`} to ${esc(row.source)}${row.currency !== 'RUB' ? ' (converted to RUB)' : ''}.</p><div><span>Gross sale</span><b>${rub(row.gross)}</b></div><div><span>Flea listing fee</span><b>−${rub(row.fees)}</b></div><div><span>Ingredient cost</span><b>−${rub(row.cost)}</b></div><div class="profit-result"><span>Estimated profit</span><b>+${rub(row.profit)}</b></div></div></div></details>
    </article>`;
  }
  function render() {
    const result = entry ? BarterProfit.rank(entry, filters()) : { rows: [], unpriced: [] };
    $('profitRefresh').disabled = loading || busy;
    $('profitRefresh').textContent = busy ? 'Checking prices…' : '↻ Refresh prices';
    $('profitStatus').textContent = busy ? 'Checking tarkov.dev…' : loading ? 'Loading barter prices…' : error ? (entry ? 'Using saved prices' : 'Prices unavailable') : kind === 'snapshot' ? 'Bundled price snapshot' : kind === 'cache' ? 'Saved price data' : entry ? 'Prices checked' : 'Prices not loaded';
    $('profitChecked').textContent = names[mode] + (entry ? ' · ' + new Date(entry.fetchedAt).toLocaleString() : ' · No price data yet');
    $('profitNext').textContent = 'Updates every 20 minutes while open' + (entry || lastAttempt ? ' · Next check ' + new Date(LootValue.dueAt(kind === 'snapshot' ? 0 : entry?.fetchedAt, lastAttempt)).toLocaleTimeString() : '');
    $('profitError').textContent = [error, storageWarning].filter(Boolean).join(' ');
    $('profitError').hidden = !$('profitError').textContent;
    $('profitBest').textContent = result.rows.length ? rub(Math.max(...result.rows.map(row => row.profit))) : '—';
    $('profitCount').textContent = result.rows.length.toLocaleString();
    $('profitMarket').textContent = names[mode];
    $('profitListCount').textContent = `${result.rows.length} profitable barter${result.rows.length === 1 ? '' : 's'} matching your filters`;
    $('profitList').innerHTML = result.rows.slice(0, limit).map(card).join('') || `<div class="profit-empty">${loading || busy ? 'Loading profitable barters…' : !entry ? 'Price data is unavailable. Try refreshing.' : 'No profitable barters match these settings. Try another trader, level or sale route.'}</div>`;
    $('profitMore').hidden = result.rows.length <= limit;
    $('profitMore').textContent = `Show more (${Math.max(0, result.rows.length - limit)} remaining)`;
    $('profitUnpriced').hidden = !result.unpriced.length;
    $('profitUnpricedCount').textContent = `${result.unpriced.length} barters need an unpriced ingredient`;
    $('profitUnpricedList').innerHTML = result.unpriced.map(row => `<li>${link(row.reward)} <small>${esc(row.traderName)} LL${row.level} · Missing purchase price: ${row.missing.map(input => esc(input.details.name)).join(', ')}</small></li>`).join('');
    $('profitFleaRule').hidden = !entry || (entry.flea.enabled && !entry.flea.firRequired);
    $('profitFleaRule').textContent = entry && !entry.flea.enabled ? 'The flea market is disabled in this mode. Trader sales are shown.' : 'This mode requires found-in-raid items for flea sales. Barter rewards are evaluated for trader sales only.';
  }
  async function fetchJSON(url, signal) {
    const response = await fetch(url, { signal });
    if (!response.ok) throw Error('Price service returned ' + response.status);
    return response.json();
  }
  function schedule() {
    clearTimeout(timer);
    if (!opened || document.hidden) return;
    timer = setTimeout(() => refresh(false), Math.max(1000, LootValue.dueAt(kind === 'snapshot' ? 0 : entry?.fetchedAt, lastAttempt) - Date.now()));
  }
  async function refresh(force) {
    if (loading || busy || !opened) return;
    if (!force && Date.now() < LootValue.dueAt(kind === 'snapshot' ? 0 : entry?.fetchedAt, lastAttempt)) { schedule(); return; }
    const token = epoch, requestMode = mode, request = new AbortController();
    controller = request; busy = true; lastAttempt = Date.now(); error = ''; render();
    const timeout = setTimeout(() => request.abort(), 30000);
    try {
      const endpoints = { items: 'items', names: 'items_en', traders: 'traders', traderNames: 'traders_en', barters: 'barters', tasks: 'tasks', taskNames: 'tasks_en' };
      const payload = Object.fromEntries(await Promise.all(Object.entries(endpoints).map(async ([key, endpoint]) => [key, await fetchJSON('https://json.tarkov.dev/' + requestMode + '/' + endpoint, request.signal)])));
      const fresh = BarterProfit.normalize(payload, requestMode);
      if (!BarterProfit.validCache(fresh, requestMode)) throw Error('Incomplete barter data returned');
      if (token !== epoch) return;
      entry = fresh; kind = 'live'; traderOptions();
      try { await cache(requestMode, fresh); } catch { if (token === epoch) storageWarning = 'Prices could not be saved in this browser.'; }
    } catch (failure) {
      if (token !== epoch) return;
      request.abort();
      error = 'Live prices could not be checked. ' + (entry ? 'Displayed estimates use the dated prices above.' : 'Check your connection and refresh.');
    } finally {
      clearTimeout(timeout);
      if (token === epoch) { busy = false; controller = null; render(); schedule(); }
    }
  }
  function traderOptions() {
    const selected = $('profitTrader').value;
    const traders = entry ? [...new Set(entry.recipes.map(recipe => recipe.trader))].map(id => ({ id, name: entry.traders[id]?.name || 'Trader' })).sort((a, b) => a.name.localeCompare(b.name)) : [];
    $('profitTrader').innerHTML = '<option value="all">Every trader</option>' + traders.map(trader => `<option value="${esc(trader.id)}">${esc(trader.name)}</option>`).join('');
    if (traders.some(trader => trader.id === selected)) $('profitTrader').value = selected;
  }
  async function loadMode() {
    const token = ++epoch;
    controller?.abort(); clearTimeout(timer);
    mode = selectedMode(); entry = null; kind = ''; loading = true; busy = false; error = ''; storageWarning = ''; lastAttempt = 0; limit = 30;
    render();
    try { const saved = await cache(mode); if (token !== epoch) return; if (BarterProfit.validCache(saved, mode)) { entry = saved; kind = 'cache'; } } catch { /* A bundled snapshot is also available. */ }
    if (!entry) {
      try {
        const snapshot = await fetchJSON('profit-snapshot.json');
        if (token !== epoch) return;
        if (BarterProfit.validCache(snapshot.modes?.[mode], mode)) { entry = snapshot.modes[mode]; kind = 'snapshot'; }
      } catch { /* Continue with the live price check. */ }
    }
    if (token !== epoch) return;
    loading = false; traderOptions(); render(); refresh(false);
  }
  window.BarterProfits = {
    mount(options = {}) {
      if (mounted) return;
      mounted = true; getScope = options.getScope || getScope; getCompleted = options.getCompleted || getCompleted;
      restorePrefs();
      for (const field of fields) $('profit' + field).addEventListener('change', () => { savePrefs(); limit = 30; if (field === 'Mode' && selectedMode() !== mode) loadMode(); else render(); });
      for (const field of ['Minimum', 'Budget', 'Management']) $('profit' + field).addEventListener('input', () => { savePrefs(); limit = 30; render(); });
      $('profitSearch').addEventListener('input', () => { limit = 30; render(); });
      $('profitRefresh').onclick = () => refresh(true);
      $('profitMore').onclick = () => { limit += 30; render(); };
      document.addEventListener('visibilitychange', () => { if (document.hidden) clearTimeout(timer); else if (opened) refresh(false); });
    },
    open() { if (!mounted) return; if (!opened || selectedMode() !== mode) { opened = true; loadMode(); } else { render(); refresh(false); } },
    progressChanged() { if (!opened) return; if (selectedMode() !== mode) loadMode(); else render(); }
  };
})();
