(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./loot-value.js') : root.LootValue);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BarterProfit = api;
})(typeof window === 'object' ? window : globalThis, function (LootValue) {
  'use strict';
  const MODES = ['regular', 'pve', 'pvp-season'];
  const RUB = '5449016a4bdc2d6f028b456f';
  const positive = value => Number.isFinite(value) && value > 0;

  function normalize({ items, names, traders, traderNames, barters, tasks, taskNames }, mode, fetchedAt = Date.now()) {
    if (!MODES.includes(mode) || !items?.data?.items || !Array.isArray(barters?.data) || !traders?.data || !names?.data || !traderNames?.data || !tasks?.data?.tasks || !taskNames?.data) {
      throw Error('Incomplete barter data returned.');
    }
    const rawItems = items.data.items;
    const currency = LootValue.fleaCurrency(items.data);
    const itemIds = new Set();
    const questIds = new Set();
    const recipes = [];
    for (const trade of barters.data) {
      const rewards = trade.rewardItems || [trade.offeredItem];
      if (rewards.length !== 1 || !rewards[0] || !positive(rewards[0].count) || !Array.isArray(trade.requiredItems) || !trade.requiredItems.length) continue;
      if (!trade.requiredItems.every(row => rawItems[row.item] && positive(row.count)) || !rawItems[rewards[0].item]) continue;
      itemIds.add(rewards[0].item);
      for (const row of trade.requiredItems) itemIds.add(row.item);
      if (trade.taskUnlock) questIds.add(trade.taskUnlock);
      recipes.push({
        id: trade.id, trader: trade.trader, level: trade.minTraderLevel || 1,
        quest: trade.taskUnlock || null, limit: trade.buyLimit ?? null,
        restock: trade.restockAmount ?? null,
        reward: { item: rewards[0].item, count: rewards[0].count },
        inputs: trade.requiredItems.map(row => ({ item: row.item, count: row.count, attributes: row.attributes || {} }))
      });
    }
    // Ammo packs can be unpacked and sold as their actual rounds.
    for (const id of [...itemIds]) {
      const item = rawItems[id];
      if (item.types?.includes('ammoBox')) for (const row of item.containsItems || []) if (rawItems[row.item]) itemIds.add(row.item);
    }
    const normalizedItems = {};
    for (const id of itemIds) {
      const item = rawItems[id];
      const buys = (item.buyFromTrader || []).filter(offer => positive(offer.priceRUB)).map(offer => {
        if (offer.taskUnlock) questIds.add(offer.taskUnlock);
        return { trader: offer.trader, price: offer.priceRUB, level: offer.minTraderLevel || 1, quest: offer.taskUnlock || null };
      });
      normalizedItems[id] = {
        id, name: String(names.data[item.name] || item.normalizedName || id),
        shortName: String(names.data[item.shortName] || names.data[item.name] || item.normalizedName || id),
        icon: item.iconLink || '', wiki: item.wikiLink || '',
        base: positive(item.basePrice) ? item.basePrice : null,
        flea: positive(currency.rate) && positive(item.avg24hPrice) && !item.types?.includes('noFlea') && !rawItems[item.properties?.baseItem]?.types?.includes('noFlea') ? item.avg24hPrice * currency.rate : null,
        updated: item.lastScan || item.updated || null,
        ammoBox: !!item.types?.includes('ammoBox'),
        contents: (item.containsItems || []).filter(row => rawItems[row.item] && positive(row.count)).map(row => ({ item: row.item, count: row.count })),
        buys,
        sells: (item.sellToTrader || []).filter(offer => positive(offer.priceRUB)).map(offer => ({ trader: offer.trader, price: offer.priceRUB, currency: offer.currency || 'RUB' }))
      };
    }
    const normalizedTraders = Object.fromEntries(Object.values(traders.data).filter(trader => trader.id).map(trader => [trader.id, {
      id: trader.id, name: String(traderNames.data[trader.name] || trader.normalizedName || 'Trader')
    }]));
    const normalizedTasks = {};
    for (const id of questIds) {
      const task = tasks.data.tasks[id];
      if (task) normalizedTasks[id] = { name: String(taskNames.data[task.name] || task.normalizedName || 'Quest unlock'), wiki: task.wikiLink || '' };
    }
    const flea = items.data.fleaMarket || {};
    return {
      version: 1, mode, fetchedAt, recipes, items: normalizedItems, traders: normalizedTraders, tasks: normalizedTasks,
      flea: { currency: currency.code, enabled: flea.enabled === true, firRequired: flea.foundInRaidRequired !== false, offerRate: flea.sellOfferFeeRate, requirementRate: flea.sellRequirementFeeRate }
    };
  }

  function validCache(data, mode) {
    return data?.version === 1 && data.mode === mode && MODES.includes(mode) && positive(data.fetchedAt) && data.fetchedAt <= Date.now() + 60000 &&
      Array.isArray(data.recipes) && data.recipes.length > 0 && data.recipes.length < 10000 && data.items && data.traders && data.tasks && data.flea &&
      Object.values(data.items).every(item => typeof item.name === 'string' && typeof item.shortName === 'string' && Array.isArray(item.buys) && item.buys.every(offer => positive(offer.price)) && Array.isArray(item.sells) && item.sells.every(offer => positive(offer.price)) && Array.isArray(item.contents)) &&
      data.recipes.every(recipe => typeof recipe.id === 'string' && data.items[recipe.reward?.item] && positive(recipe.reward?.count) && Array.isArray(recipe.inputs) && recipe.inputs.length && recipe.inputs.every(row => data.items[row.item] && positive(row.count) && row.attributes && typeof row.attributes === 'object'));
  }

  // Formula and mode-specific rates follow tarkov.dev/modules/flea-market-fee.mjs.
  function fleaFee(base, price, count, flea, intelligence = 0, management = 0) {
    if (![base, price, count].every(positive) || !Number.isFinite(flea.offerRate) || flea.offerRate < 0 || !Number.isFinite(flea.requirementRate) || flea.requirementRate < 0) return null;
    let offerPower = Math.log10(base / price);
    let requirementPower = Math.log10(price / base);
    if (price < base) offerPower = Math.pow(offerPower, 1.08);
    else requirementPower = Math.pow(requirementPower, 1.08);
    const skill = Math.min(51, Math.max(0, Number(management) || 0));
    const reduction = Number(intelligence) >= 3 ? 1 - (skill * 0.01 + 1) * 0.3 : 1;
    const fee = Math.ceil(base * flea.offerRate * Math.pow(4, offerPower) * count + price * flea.requirementRate * Math.pow(4, requirementPower) * count);
    return Number.isFinite(fee) ? Math.ceil(fee * reduction) : null;
  }

  function buyPrice(item, data, settings) {
    if (item.id === RUB) return { price: 1, source: 'Roubles', level: 0 };
    const offers = item.buys.filter(offer => offer.level <= settings.level && (!offer.quest || settings.completed.has(offer.quest)))
      .map(offer => ({ price: offer.price, source: data.traders[offer.trader]?.name || 'Trader', level: offer.level }));
    const flea = settings.flea && data.flea.enabled && positive(item.flea) ? { price: item.flea, source: 'Flea · 24h average', level: 0 } : null;
    if (settings.costBasis === 'flea' && flea) return flea;
    if (flea) offers.push(flea);
    return offers.sort((a, b) => a.price - b.price)[0] || null;
  }

  function saleOptions(item, count, data, settings) {
    const options = item.sells.map(offer => ({ gross: offer.price * count, fees: 0, net: offer.price * count, source: data.traders[offer.trader]?.name || 'Trader', currency: offer.currency, flea: false, saleItem: item, saleCount: count }));
    if (settings.sale !== 'trader' && settings.flea && data.flea.enabled && !data.flea.firRequired && positive(item.flea)) {
      const fees = fleaFee(item.base, item.flea, count, data.flea, settings.intelligence, settings.management);
      if (fees !== null) options.push({ gross: item.flea * count, fees, net: item.flea * count - fees, source: 'Flea · 24h average', currency: 'RUB', flea: true, saleItem: item, saleCount: count });
    }
    return options;
  }

  function rank(data, options = {}) {
    const settings = { level: 4, completed: new Set(), flea: true, costBasis: 'best', sale: 'best', intelligence: 0, management: 0, trader: 'all', query: '', minimum: 0, budget: 0, unlocks: 'all', order: 'profit', ...options };
    const rows = [], unpriced = [];
    const query = settings.query.trim().toLowerCase();
    for (const recipe of data.recipes) {
      const reward = data.items[recipe.reward.item];
      const trader = data.traders[recipe.trader]?.name || 'Trader';
      const locked = !!recipe.quest && !settings.completed.has(recipe.quest);
      if (recipe.level > settings.level || recipe.restock === 0 || settings.trader !== 'all' && recipe.trader !== settings.trader || settings.unlocks === 'known' && locked) continue;
      if (query && ![reward.name, reward.shortName, trader, ...recipe.inputs.map(row => data.items[row.item].name)].join(' ').toLowerCase().includes(query)) continue;
      const inputs = recipe.inputs.map(row => ({ ...row, details: data.items[row.item], buy: row.attributes.foundInRaid ? null : buyPrice(data.items[row.item], data, settings) }));
      const missing = inputs.filter(row => !row.buy);
      if (missing.length) { unpriced.push({ ...recipe, reward, rewardCount: recipe.reward.count, traderName: trader, missing }); continue; }
      const cost = inputs.reduce((sum, row) => sum + row.count * row.buy.price, 0);
      if (!positive(cost) || settings.budget > 0 && cost > settings.budget) continue;
      const sales = saleOptions(reward, recipe.reward.count, data, settings);
      if (reward.ammoBox && reward.contents.length === 1) {
        const content = reward.contents[0], ammo = data.items[content.item];
        if (ammo) for (const sale of saleOptions(ammo, recipe.reward.count * content.count, data, settings)) sales.push({ ...sale, unpack: true });
      }
      const best = sales.sort((a, b) => b.net - a.net)[0];
      if (!best) continue;
      const profit = best.net - cost;
      if (profit <= 0 || profit < settings.minimum) continue;
      rows.push({ ...recipe, reward, rewardCount: recipe.reward.count, traderName: trader, inputs, cost, ...best, profit, roi: profit / cost * 100, locked, questDetails: data.tasks[recipe.quest] || null });
    }
    rows.sort(settings.order === 'roi' ? (a, b) => b.roi - a.roi || b.profit - a.profit : (a, b) => b.profit - a.profit || b.roi - a.roi);
    return { rows, unpriced };
  }
  return { MODES, normalize, validCache, fleaFee, rank };
});
