// Meal log dialog: the items of one meal, product search, add and remove.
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
  let results = [];

  function setMsg(text, kind = '') {
    $('searchMsg').textContent = text;
    $('searchMsg').dataset.kind = kind;
  }

  function renderHead() {
    const day = getDay();
    const m = day.meals.find((x) => x.meal_type === meal);
    $('mealTitle').textContent = LABELS.meal[meal];
    $('mealSub').textContent = m ? `${fmt(m.items)} פריטים · ${fmt(m.kcal)} קק"ל` : 'עוד לא הוספת כלום';
    $('mealTabs').innerHTML = Object.entries(LABELS.meal).map(([type, name]) => `
      <button type="button" role="tab" class="chip" data-meal="${type}" aria-selected="${type === meal}">${name}</button>`).join('');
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

  function kcalFor(food, grams) {
    return Math.round((food.kcal_per_100g * grams) / 100);
  }

  function renderResults() {
    $('results').innerHTML = results.map((f, idx) => `
      <li class="meal-result" data-idx="${idx}">
        <div class="meal-item__name">
          <span class="en">${esc(f.name)}</span>
          <small>${f.brand ? `<span class="en">${esc(f.brand)}</span> · ` : ''}${fmt(Math.round(f.kcal_per_100g))} קק"ל, ${fmt(f.protein_per_100g)} ג' חלבון ל-100 ג'</small>
        </div>
        <label class="meal-grams">
          <input type="number" min="1" max="3000" step="1" value="100" aria-label="גרם">
          <span>ג'</span>
        </label>
        <span class="meal-item__kcal" data-preview>${fmt(kcalFor(f, 100))} קק"ל</span>
        <button type="button" class="btn btn-ghost meal-add" data-add>הוספה</button>
      </li>`).join('');
  }

  function renderAll() {
    renderHead();
    renderItems();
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

  async function add(row) {
    const food = results[Number(row.dataset.idx)];
    const grams = Number(row.querySelector('input').value);
    const button = row.querySelector('[data-add]');
    button.disabled = true;
    try {
      await api('/api/meals', {
        method: 'POST',
        body: { foodId: food.food_id, grams, mealType: meal, date: localDate() },
      });
      await refresh();
      renderAll();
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
    } catch (err) {
      setMsg(err.message, 'error');
      button.disabled = false;
    }
  }

  function init(options) {
    ({ getDay, refresh } = options);
    dialog = $('mealDialog');

    $('searchForm').addEventListener('submit', search);

    $('mealTabs').addEventListener('click', (e) => {
      const tab = e.target.closest('[data-meal]');
      if (!tab) return;
      meal = tab.dataset.meal;
      renderAll();
    });

    $('mealItems').addEventListener('click', (e) => {
      const button = e.target.closest('[data-remove]');
      if (button) remove(button);
    });

    $('results').addEventListener('click', (e) => {
      const row = e.target.closest('.meal-result');
      if (row && e.target.closest('[data-add]')) add(row);
    });
    // Live calories for the typed amount, and Enter in the grams box adds the product
    $('results').addEventListener('input', (e) => {
      const row = e.target.closest('.meal-result');
      if (!row) return;
      const grams = Number(e.target.value) || 0;
      row.querySelector('[data-preview]').textContent = `${fmt(kcalFor(results[Number(row.dataset.idx)], grams))} קק"ל`;
    });
    $('results').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
      e.preventDefault();
      add(e.target.closest('.meal-result'));
    });

    // A click on the dark backdrop closes the dialog
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) dialog.close();
    });
  }

  function open(type) {
    meal = type;
    setMsg('');
    renderAll();
    dialog.showModal();
    $('searchInput').focus();
  }

  return { init, open };
})();
