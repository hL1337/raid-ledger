/* Presentation preferences are separate from quest progress and log sync. */
window.LedgerUI = (() => {
  const key = 'raid-ledger-layout-v1';
  const layerIds = ['extractLayer', 'cacheLayer', 'questLayer', 'kordLayer', 'highLootLayer', 'bossLayer', 'doorLayer'];
  function mount({refresh}) {
    const $ = selector => document.querySelector(selector);
    const all = selector => [...document.querySelectorAll(selector)];
    const dialog = $('#mapSettingsDialog');
    let prefs = {};
    try { prefs = JSON.parse(localStorage.getItem(key)) || {}; } catch {}
    for (const id of layerIds) {
      if (typeof prefs.layers?.[id] === 'boolean') $('#' + id).checked = prefs.layers[id];
    }
    if (['all', 'current'].includes(prefs.questFloors)) $('#questFloors').value = prefs.questFloors;
    $('#questFloors').addEventListener('change', () => { save(); refresh(); });
    function save() {
      try { localStorage.setItem(key, JSON.stringify({tab: prefs.tab, questFloors: $('#questFloors').value, layers: Object.fromEntries(layerIds.map(id => [id, $('#' + id).checked]))})); } catch {}
    }
    function sync() {
      $('#layerCount').textContent = layerIds.filter(id => $('#' + id).checked).length;
      all('[data-layer-mirror]').forEach(input => { input.checked = $('#' + input.dataset.layerMirror).checked; });
    }
    function selectTab(name, focus = false) {
      const tabs = all('[data-settings-tab]');
      if (!tabs.some(tab => tab.dataset.settingsTab === name)) name = 'layers';
      prefs.tab = name;
      tabs.forEach(tab => {
        const selected = tab.dataset.settingsTab === name;
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
        if (selected && focus) tab.focus();
      });
      all('[data-settings-panel]').forEach(panel => { panel.hidden = panel.dataset.settingsPanel !== name; });
      save();
    }
    layerIds.forEach(id => $('#' + id).addEventListener('change', () => { sync(); save(); }));
    all('[data-layer-mirror]').forEach(input => input.addEventListener('change', () => {
      const master = $('#' + input.dataset.layerMirror);
      master.checked = input.checked;
      master.dispatchEvent(new Event('change', {bubbles: true}));
    }));
    all('[data-layer-preset]').forEach(button => button.addEventListener('click', () => {
      const presets = {quest: ['extractLayer', 'questLayer', 'doorLayer'], loot: ['extractLayer', 'cacheLayer', 'highLootLayer', 'doorLayer'], all: layerIds};
      const enabled = presets[button.dataset.layerPreset];
      for (const id of layerIds) {
        const input = $('#' + id), checked = enabled.includes(id);
        if (input.checked !== checked) { input.checked = checked; input.dispatchEvent(new Event('change', {bubbles: true})); }
      }
      sync(); save(); refresh();
    }));
    all('[data-settings-tab]').forEach(tab => {
      tab.addEventListener('click', () => selectTab(tab.dataset.settingsTab));
      tab.addEventListener('keydown', event => {
        const tabs = all('[data-settings-tab]'), index = tabs.indexOf(tab);
        let next;
        if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
        if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
        if (event.key === 'Home') next = 0;
        if (event.key === 'End') next = tabs.length - 1;
        if (next !== undefined) { event.preventDefault(); selectTab(tabs[next].dataset.settingsTab, true); }
      });
    });
    $('#mapSettingsOpen').addEventListener('click', () => { sync(); dialog.showModal(); });
    function questFilterSummary() {
      const availability = $('#mapAvailability');
      const maxLevel = Number($('#mapLevel').value);
      $('#missionActiveFilter').textContent = availability.selectedOptions[0].textContent + (maxLevel < 100 ? ' · ≤ Lv. ' + maxLevel : '');
    }
    ['mapAvailability', 'mapLevel'].forEach(id => $('#' + id).addEventListener('input', questFilterSummary));
    sync(); selectTab(prefs.tab); questFilterSummary();
  }
  return {mount};
})();
