// Meal dialog: the items of one meal, plus two ways to add to it.
//  - "What should I eat?": the server suggests products for this meal, the user goes through them one by one
//  - "Search": free-text product search
// The dashboard owns the day data; this file asks it to refresh after every change.
const MealLog = (() => {
  const $ = (id) => document.getElementById(id);
  const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  let dialog;
  let getDay;
  let refresh;
  let meal = 'breakfast';
  let mode = 'suggest';
  let results = [];

  // Suggestion walk: one batch from the server, a position in it, and what the user already passed on
  const walk = { items: [], index: 0, budget: null, seen: new Set(), skippedCats: new Set(), loading: false, request: 0 };

  function setMsg(text, kind = '') {
    $('searchMsg').textContent = text;
    $('searchMsg').dataset.kind = kind;
  }

  // ---------- head, tabs, logged items ----------

  function renderHead() {
    const m = getDay().meals.find((x) => x.meal_type === meal);
    $('mealTitle').textContent = LABELS.meal[meal];
    $('mealSub').textContent = m ? `${fmt(m.items)} פריטים · ${fmt(m.kcal)} קק"ל` : 'עוד לא הוספת כלום';
    $('mealTabs').innerHTML = Object.entries(LABELS.meal).map(([type, name]) => `
      <button type="button" role="tab" class="chip" data-meal="${type}" aria-selected="${type === meal}">${name}</button>`).join('');
    document.querySelectorAll('.meal-modes [data-mode]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
    $('suggestPane').hidden = mode !== 'suggest';
    $('searchPane').hidden = mode !== 'search';
  }

  function renderItems() {
    const items = getDay().items.filter((i) => i.meal_type === meal);
    $('mealItems').hidden = items.length === 0;
    $('mealItems').innerHTML = items.map((i) => `
      <li class="meal-item">
        <div class="meal-item__name">
          <span class="en">${esc(i.name)}</span>
          <small>${i.brand ? `<span class="en">${esc(i.brand)}</span> · ` : ''}${fmt(i.grams)} ג'</small>
        </div>
        <span class="meal-item__kcal">${fmt(i.kcal)} קק"ל</span>
        <button type="button" class="meal-x" data-remove="${i.log_id}" aria-label="הסרה">×</button>
      </li>`).join('');
  }

  function renderAll() {
    renderHead();
    renderItems();
  }

  async function addToLog(foodId, grams) {
    await api('/api/meals', { method: 'POST', body: { foodId, grams, mealType: meal, date: localDate() } });
    await refresh();
    renderAll();
  }

  // ---------- suggestions ----------

  function current() {
    return walk.items[walk.index] || null;
  }

  function servingLabel(food) {
    const text = food.household_serving ? `${esc(food.household_serving)} · ` : '';
    return `<span class="en">${text}${fmt(food.serving_g)} g</span>`;
  }

  function renderSuggestion() {
    const b = walk.budget;
    if (b) {
      $('suggestBudget').innerHTML = b.kcalBudget > 0
        ? `נשארו <b>${fmt(b.kcalBudget)}</b> קק"ל ל${LABELS.meal[meal]} · <b>${fmt(b.proteinLeftG)}</b> ג' חלבון להיום`
        : `סיימת את התקציב ל${LABELS.meal[meal]}`;
    }

    const food = current();
    $('suggestActions').hidden = !food;
    if (walk.loading) {
      $('suggestCard').innerHTML = '<p class="suggest__empty">מחפשים הצעות שמתאימות לך...</p>';
      $('suggestCount').textContent = '';
      return;
    }
    if (!food) {
      const full = b && b.kcalBudget < 60;
      $('suggestCard').innerHTML = `
        <p class="suggest__empty">${full
          ? 'אין מקום לעוד ארוחה כאן היום. אפשר עדיין להוסיף דרך החיפוש.'
          : 'אין עוד הצעות שמתאימות לך כאן.'}</p>
        ${!full && (walk.seen.size || walk.skippedCats.size)
          ? '<button type="button" class="btn btn-ghost" id="suggestReset">להתחיל מחדש</button>' : ''}`;
      $('suggestCount').textContent = '';
      return;
    }

    const share = Math.round((food.kcal / b.kcalBudget) * 100);
    const proteinPct = food.kcal ? Math.round((food.protein_g * 4 * 100) / food.kcal) : 0;
    const notes = [];
    if (food.high_sugar) notes.push('הרבה סוכר לארוחה אחת');
    if (food.high_sodium) notes.push('הרבה נתרן לארוחה אחת');

    $('suggestCard').innerHTML = `
      <span class="suggest__category en">${esc(food.category)}</span>
      <h3 class="en">${esc(food.name)}</h3>
      <p class="suggest__brand">${food.brand ? `<span class="en">${esc(food.brand)}</span> · ` : ''}מנה: ${servingLabel(food)}</p>
      <div class="suggest__stats">
        <div><b>${fmt(food.kcal)}</b><small>קק"ל</small></div>
        <div><b>${fmt(food.protein_g)}</b><small>ג' חלבון</small></div>
        <div><b>${fmt(food.sugars_g)}</b><small>ג' סוכר</small></div>
        <div><b>${fmt(food.sodium_mg)}</b><small>מ"ג נתרן</small></div>
      </div>
      <div class="suggest__fit" title="חלק מהתקציב לארוחה">
        <div class="bento__meter"><i style="--v:${Math.min(share, 100) / 100}"></i></div>
        <span><bdi>${share}%</bdi> מהתקציב לארוחה · <bdi>${proteinPct}%</bdi> מהקלוריות מחלבון</span>
      </div>
      ${notes.length ? `<p class="suggest__warn">${notes.join(' · ')}</p>` : ''}
      <form class="suggest__add" id="suggestAdd">
        <label class="meal-grams"><input type="number" id="suggestGrams" min="1" max="3000" step="1" value="${Math.round(food.serving_g)}" aria-label="גרם"><span>ג'</span></label>
        <button type="submit" class="btn btn-primary">הוספה ל${LABELS.meal[meal]}</button>
      </form>`;
    $('suggestSkipType').innerHTML = `לא בא לי <span class="en">${esc(food.category)}</span>`;
    $('suggestCount').textContent = `הצעה ${walk.index + 1} מתוך ${walk.items.length}`;
  }

  async function loadSuggestions({ reset = false } = {}) {
    if (reset) {
      walk.seen.clear();
      walk.skippedCats.clear();
    }
    const request = ++walk.request;
    walk.loading = true;
    walk.items = [];
    walk.index = 0;
    renderSuggestion();
    const params = new URLSearchParams({
      date: localDate(),
      meal,
      skipFoods: [...walk.seen].join(','),
      skipCategories: [...walk.skippedCats].join(','),
    });
    let res = null;
    let error = null;
    try {
      res = await api(`/api/meals/suggestions?${params}`);
    } catch (err) {
      error = err;
    }
    if (request !== walk.request) return;   // a newer request (another meal, another click) wins
    walk.loading = false;
    if (error) setMsg(error.message, 'error');
    else {
      walk.budget = res.budget;
      walk.items = res.items;
      if (current()) walk.seen.add(current().food_id);
    }
    renderSuggestion();
  }

  // Move to the next suggestion that is not in a skipped category; fetch a new batch at the end
  function advance() {
    do walk.index++;
    while (walk.index < walk.items.length && walk.skippedCats.has(walk.items[walk.index].category_id));
    if (walk.index >= walk.items.length) {
      loadSuggestions();
      return;
    }
    walk.seen.add(current().food_id);
    renderSuggestion();
  }

  // ---------- search ----------

  function kcalFor(food, grams) {
    return Math.round((food.kcal_per_100g * grams) / 100);
  }

  function defaultGrams(food) {
    return food.serving_g ? Math.round(food.serving_g) : 100;
  }

  function renderResults() {
    $('results').innerHTML = results.map((f, idx) => `
      <li class="meal-result" data-idx="${idx}">
        <div class="meal-item__name">
          <span class="en">${esc(f.name)}</span>
          <small>${f.brand ? `<span class="en">${esc(f.brand)}</span> · ` : ''}${fmt(Math.round(f.kcal_per_100g))} קק"ל, ${fmt(f.protein_per_100g)} ג' חלבון ל-100 ג'</small>
        </div>
        <label class="meal-grams">
          <input type="number" min="1" max="3000" step="1" value="${defaultGrams(f)}" aria-label="גרם">
          <span>ג'</span>
        </label>
        <span class="meal-item__kcal" data-preview>${fmt(kcalFor(f, defaultGrams(f)))} קק"ל</span>
        <button type="button" class="btn btn-ghost meal-add" data-add>הוספה</button>
      </li>`).join('');
  }

  async function search(e) {
    e.preventDefault();
    const q = $('searchInput').value.trim();
    if (!q) return;
    setMsg('מחפשים...');
    $('results').innerHTML = '';
    try {
      results = await api(`/api/foods/search?q=${encodeURIComponent(q)}`);
      setMsg(results.length ? '' : 'לא נמצאו מוצרים מתאימים. נסו מילה אחרת.');
      renderResults();
    } catch (err) {
      setMsg(err.message, 'error');
    }
  }

  async function addResult(row) {
    const food = results[Number(row.dataset.idx)];
    const grams = Number(row.querySelector('input').value);
    const button = row.querySelector('[data-add]');
    button.disabled = true;
    try {
      await addToLog(food.food_id, grams);
      setMsg(`נוסף ל${LABELS.meal[meal]}: ${fmt(kcalFor(food, grams))} קק"ל`, 'ok');
    } catch (err) {
      setMsg(err.message, 'error');
    } finally {
      button.disabled = false;
    }
  }

  async function remove(button) {
    button.disabled = true;
    try {
      await api(`/api/meals/${button.dataset.remove}`, { method: 'DELETE' });
      await refresh();
      renderAll();
      if (mode === 'suggest') loadSuggestions();   // the budget grew
    } catch (err) {
      setMsg(err.message, 'error');
      button.disabled = false;
    }
  }

  // ---------- wiring ----------

  function setMode(next) {
    mode = next;
    setMsg('');
    renderHead();
    if (mode === 'suggest') loadSuggestions();
    else $('searchInput').focus();
  }

  function init(options) {
    ({ getDay, refresh } = options);
    dialog = $('mealDialog');

    $('mealTabs').addEventListener('click', (e) => {
      const tab = e.target.closest('[data-meal]');
      if (!tab || tab.dataset.meal === meal) return;
      meal = tab.dataset.meal;
      setMsg('');
      renderAll();
      if (mode === 'suggest') loadSuggestions({ reset: true });
    });

    document.querySelector('.meal-modes').addEventListener('click', (e) => {
      const b = e.target.closest('[data-mode]');
      if (b && b.dataset.mode !== mode) setMode(b.dataset.mode);
    });

    $('mealItems').addEventListener('click', (e) => {
      const button = e.target.closest('[data-remove]');
      if (button) remove(button);
    });

    // Suggestions
    $('suggestNext').addEventListener('click', advance);
    $('suggestSkipType').addEventListener('click', () => {
      if (!current()) return;
      walk.skippedCats.add(current().category_id);
      advance();
    });
    $('suggestCard').addEventListener('click', (e) => {
      if (e.target.closest('#suggestReset')) loadSuggestions({ reset: true });
    });
    $('suggestCard').addEventListener('submit', async (e) => {
      e.preventDefault();
      const food = current();
      if (!food) return;
      const grams = Number($('suggestGrams').value);
      const button = e.target.querySelector('button');
      button.disabled = true;
      try {
        await addToLog(food.food_id, grams);
        setMsg(`נוסף ל${LABELS.meal[meal]}: ${food.name}`, 'ok');
        await loadSuggestions();   // the budget is smaller now, so the next options change
      } catch (err) {
        setMsg(err.message, 'error');
        button.disabled = false;
      }
    });

    // Search
    $('searchForm').addEventListener('submit', search);
    $('results').addEventListener('click', (e) => {
      const row = e.target.closest('.meal-result');
      if (row && e.target.closest('[data-add]')) addResult(row);
    });
    $('results').addEventListener('input', (e) => {
      const row = e.target.closest('.meal-result');
      if (!row) return;
      const grams = Number(e.target.value) || 0;
      row.querySelector('[data-preview]').textContent = `${fmt(kcalFor(results[Number(row.dataset.idx)], grams))} קק"ל`;
    });
    $('results').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
      e.preventDefault();
      addResult(e.target.closest('.meal-result'));
    });

    // A click on the dark backdrop closes the dialog
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) dialog.close();
    });
  }

  function open(type, startMode = 'suggest') {
    meal = type;
    mode = startMode;
    setMsg('');
    renderAll();
    dialog.showModal();
    if (mode === 'suggest') loadSuggestions({ reset: true });
    else $('searchInput').focus();
  }

  return { init, open };
})();
