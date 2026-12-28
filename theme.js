/* The slider drives the existing loot-value dropdown, which stays the source of truth. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const link = (sliderId, targetId, event, read, write, text) => {
    const slider = $(sliderId), target = $(targetId), output = $(sliderId + 'Value');
    const show = () => {
      const position = (slider.value - slider.min) / (slider.max - slider.min) * 100;
      slider.style.setProperty('--fill', position + '%');
      output.style.left = Math.min(94, Math.max(6, position)) + '%';
      output.textContent = text(target);
      slider.setAttribute('aria-valuetext', output.textContent);
    };
    const pull = () => { slider.value = read(target); show(); };
    slider.addEventListener('input', () => {
      write(target, slider.value);
      target.dispatchEvent(new Event(event, {bubbles: true}));
      show();
    });
    target.addEventListener(event, pull);
    pull();
    return pull;
  };
  const pullLoot = link('lootSlider', 'highLootMin', 'change', t => t.selectedIndex, (t, v) => { t.selectedIndex = Number(v); }, t => t.selectedOptions[0].textContent);
  // Saved loot preferences are restored after the data loads; the summary redraws at that point.
  new MutationObserver(pullLoot).observe($('highLootSummary'), {childList: true, characterData: true, subtree: true});
})();
