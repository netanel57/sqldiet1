const $ = (id) => document.getElementById(id);

document.getElementById('logout').addEventListener('click', async () => {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  window.location.href = '/';
});

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'לילה טוב';
  if (h < 12) return 'בוקר טוב';
  if (h < 17) return 'צהריים טובים';
  if (h < 21) return 'ערב טוב';
  return 'לילה טוב';
}

// Escapes text before it goes into innerHTML (names and dislikes come from the user)
function esc(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// A bar chart where each bar is one option and the user's own option is highlighted
function bars(items) {
  return items.map((item, i) => `
    <div class="bento__bar-col"${item.peak ? ' data-peak' : ''}>
      <div class="bento__bar-slot"><span class="bento__bar"${item.peak ? ' data-peak' : ''} style="--h:${item.h.toFixed(3)};--i:${i}"></span></div>
      <span class="bento__bar-label">${esc(item.label)}</span>
    </div>`).join('');
}

function meter(label, eaten, limit, unit, kind, i) {
  const ratio = limit ? Math.min(eaten / limit, 1) : 0;
  return `
    <div>
      <div class="bento__meter-label"><span>${esc(label)}</span><span>${fmt(eaten)} / ${fmt(limit)} ${unit}</span></div>
      <div class="bento__meter" data-kind="${kind}"><i style="--v:${ratio};--i:${i}"></i></div>
    </div>`;
}

// Today's ring and meters. All numbers come from SQL (intake vs target per nutrient).
function renderToday(day) {
  const byId = Object.fromEntries(day.nutrients.map((n) => [n.nutrient_id, n]));
  const kcal = byId[1008];
  const protein = byId[1003];

  $('todayDate').textContent = new Date(`${day.date}T12:00`).toLocaleDateString('he-IL', { day: 'numeric', month: 'long' });
  const left = kcal.target - kcal.eaten;
  $('kcalLeft').textContent = fmt(Math.round(Math.abs(left)));
  $('kcalLeftLabel').textContent = left >= 0 ? 'קלוריות נשארו' : 'קלוריות מעל היעד';
  const ratio = Math.min(kcal.eaten / kcal.target, 1);
  $('ringFill').style.setProperty('--off', String(1 - ratio));
  $('ringFill').style.opacity = ratio > 0 ? 1 : 0;   // a 0% arc would still show its round cap
  $('todayTitle').textContent = `${fmt(Math.round(kcal.eaten))} מתוך ${fmt(kcal.target)} קלוריות`;
  $('todayNote').textContent = day.items.length
    ? `${fmt(day.items.length)} פריטים ביומן היום. הגבולות לפי ערכי FDA.`
    : 'עוד לא תיעדת ארוחות היום. הגבולות לפי ערכי FDA.';

  const limits = day.nutrients.filter((n) => n.limit_type !== 'none');
  $('meters').innerHTML = [
    meter('חלבון', protein.eaten, protein.target, LABELS.unit.g, 'min', 0),
    '<div class="bento__meters-head">גבולות יומיים</div>',
    ...limits.map((n, i) => meter(
      `${LABELS.nutrient[n.nutrient_id] || n.name}${n.limit_type === 'min' ? ' (לפחות)' : ''}`,
      n.eaten, n.target, LABELS.unit[n.unit] || n.unit, n.eaten > n.target && n.limit_type === 'max' ? 'over' : n.limit_type, i + 1,
    )),
  ].join('');
}

// Small card at the bottom: the target calculation as five short lines
function renderFormula(me) {
  const adj = me.target_kcal - me.tdee;
  const lines = [
    ['', 'BMR', fmt(me.bmr)],
    ['×', 'מקדם פעילות', me.activity_factor],
    ['=', 'TDEE', fmt(me.tdee)],
    [adj < 0 ? '−' : '+', LABELS.goal[me.goal_name], fmt(Math.abs(adj))],
    ['=', 'יעד יומי', fmt(me.target_kcal), true],
  ];
  $('formula').innerHTML = lines.map(([op, label, value, goal]) => `
    <li${goal ? ' data-goal' : ''}><span class="op">${op}</span><span>${esc(label)}</span><b>${esc(value)}</b></li>`).join('');

  const gender = me.gender === 'male' ? 'גבר' : 'אישה';
  $('inputs').textContent = `${gender}, ${me.age}, ${me.height_cm} ס"מ, ${me.weight_kg} ק"ג`
    + (me.target_kcal === 1200 && me.tdee + me.daily_kcal_adjustment < 1200 ? ' · לא פחות מ-1,200' : '');
}

const GOAL_SHORT = { cut: 'חיטוב', bulk: 'מסה', maintain: 'שמירה' };

function renderProtein(me, goals) {
  $('proteinValue').textContent = fmt(me.target_protein_g);
  const perKg = goals.find((g) => g.name === me.goal_name)?.protein_g_per_kg;
  $('proteinNote').textContent = `${perKg} ג' לכל ק"ג`;
  const max = Math.max(...goals.map((g) => g.protein_g_per_kg));
  $('proteinBars').innerHTML = bars(goals.map((g) => ({
    label: `${GOAL_SHORT[g.name]} · ${g.protein_g_per_kg}`,
    h: g.protein_g_per_kg / max,
    peak: g.name === me.goal_name,
  })));
}

function renderWeight(me) {
  $('weightValue').textContent = me.weight_kg;
  const bmi = me.weight_kg / ((me.height_cm / 100) ** 2);
  $('bmiNote').textContent = `BMI ${bmi.toFixed(1)}`;

  // BMI scale from 15 to 35, split at the WHO cut-offs
  const bands = [
    { label: 'נמוך', from: 15, to: 18.5 },
    { label: 'תקין', from: 18.5, to: 25 },
    { label: 'עודף', from: 25, to: 30 },
    { label: 'השמנה', from: 30, to: 35 },
  ];
  const position = Bento.clamp((bmi - 15) / 20, 0, 1);
  const inBand = (b) => bmi >= b.from && (bmi < b.to || b.to === 35);
  $('bmiScale').innerHTML = `
    <div class="bento__scale-track">${bands.map((b) => `<span style="flex:${b.to - b.from}"${inBand(b) ? ' data-on' : ''}></span>`).join('')}</div>
    <span class="bento__scale-marker" style="--p:${position.toFixed(3)}"></span>
    <div class="bento__scale-labels">${bands.map((b) => `<span style="flex:${b.to - b.from};text-align:center">${b.label}</span>`).join('')}</div>`;
}

function renderActivity(me) {
  const factors = Object.keys(LABELS.activity).map(Number);
  $('activityFactor').textContent = `×${me.activity_factor}`;
  $('activityTitle').textContent = LABELS.activity[String(me.activity_factor)] || me.activity_factor;
  $('activityBars').innerHTML = bars(factors.map((f) => ({
    label: `×${f}`,
    h: (f - 1) / 0.9,
    peak: f === Number(me.activity_factor),
  })));
}

// Avoided tags and disliked keywords. Every switch and chip writes to the database right away.
function renderAvoid(me) {
  const all = Object.keys(LABELS.tag);
  let on = 0;
  $('switches').innerHTML = all.map((tag) => {
    const avoided = me.avoidedTags.includes(tag);
    const html = `
      <button type="button" class="bento__setting bento__tile" data-tag="${tag}" role="switch" aria-checked="${avoided}"${avoided ? '' : ' data-off'}>
        <span class="bento__setting-label">${esc(LABELS.tag[tag])}</span>
        <span class="bento__switch" style="--i:${avoided ? on : 0}"></span>
      </button>`;
    if (avoided) on++;
    return html;
  }).join('');
  $('avoidCount').textContent = on ? `נמנע מ-${on} מתוך ${all.length}` : 'אין הגבלות';
  renderDislikes(me.dislikes);
}

function renderDislikes(dislikes) {
  $('dislikes').innerHTML = dislikes.map((k) => `
    <span class="bento__dislike">${esc(k)}<button type="button" data-dislike="${esc(k)}" aria-label="הסרה">×</button></span>`).join('')
    + `<form class="bento__dislike-add" id="dislikeForm"><input type="text" id="dislikeInput" class="ltr" maxlength="50" placeholder="+ מזון שלא אוהבים" aria-label="מזון שלא אוהבים, באנגלית"></form>`;
}

function avoidError(message) {
  $('avoidNote').textContent = message;
  $('avoidNote').dataset.kind = 'error';
}

function bindAvoid(me) {
  $('switches').addEventListener('click', async (e) => {
    const sw = e.target.closest('[data-tag]');
    if (!sw || sw.disabled) return;
    const tag = sw.dataset.tag;
    const avoid = sw.hasAttribute('data-off');
    // Flip right away, roll back if the server says no
    sw.dataset.touched = '';
    sw.toggleAttribute('data-off', !avoid);
    sw.setAttribute('aria-checked', String(avoid));
    sw.disabled = true;
    try {
      me.avoidedTags = await api(`/api/me/avoided-tags/${tag}`, { method: avoid ? 'PUT' : 'DELETE' });
      const on = me.avoidedTags.length;
      $('avoidCount').textContent = on ? `נמנע מ-${on} מתוך ${Object.keys(LABELS.tag).length}` : 'אין הגבלות';
    } catch (err) {
      sw.toggleAttribute('data-off', avoid);
      sw.setAttribute('aria-checked', String(!avoid));
      avoidError(err.message);
    } finally {
      sw.disabled = false;
    }
  });

  $('dislikes').addEventListener('click', async (e) => {
    const x = e.target.closest('[data-dislike]');
    if (!x) return;
    try {
      me.dislikes = await api(`/api/me/dislikes/${encodeURIComponent(x.dataset.dislike)}`, { method: 'DELETE' });
      renderDislikes(me.dislikes);
    } catch (err) {
      avoidError(err.message);
    }
  });

  $('dislikes').addEventListener('submit', async (e) => {
    e.preventDefault();
    const keyword = $('dislikeInput').value.trim();
    if (!keyword) return;
    try {
      me.dislikes = await api('/api/me/dislikes', { method: 'POST', body: { keyword } });
      renderDislikes(me.dislikes);
      $('dislikeInput').focus();
    } catch (err) {
      avoidError(err.message);
    }
  });
}

// The meal log card: every meal with what was logged in it, and two ways to add more
const MAX_ITEMS_SHOWN = 2;

function renderMeals(day) {
  const totals = Object.fromEntries(day.meals.map((m) => [m.meal_type, m]));
  $('meals').innerHTML = Object.entries(LABELS.meal).map(([type, name], i) => {
    const m = totals[type];
    const items = day.items.filter((it) => it.meal_type === type);
    const shown = items.slice(0, MAX_ITEMS_SHOWN);
    return `
    <div class="bento__meal bento__well"${m ? ' data-filled' : ''}>
      <div class="bento__meal-head">
        <span class="bento__slot-dot" style="--i:${i}"></span>
        <b>${name}</b>
        <span class="bento__meal-kcal">${m ? `${fmt(m.kcal)} קק"ל` : ''}</span>
        <button type="button" class="bento__meal-btn" data-open="${type}" data-mode="suggest">מה לאכול?</button>
        <button type="button" class="bento__meal-btn" data-open="${type}" data-mode="search" aria-label="חיפוש והוספה ל${name}">+</button>
      </div>
      ${items.length ? `<ul class="bento__meal-items">${shown.map((it) => `
        <li><span class="en">${esc(it.name)}</span><small>${fmt(it.grams)} ג' · ${fmt(it.kcal)} קק"ל</small></li>`).join('')}
        ${items.length > shown.length ? `<li class="more"><button type="button" data-open="${type}" data-mode="search">ועוד ${items.length - shown.length}</button></li>` : ''}
      </ul>` : ''}
    </div>`;
  }).join('');
  const total = Math.round(day.nutrients.find((n) => n.nutrient_id === 1008).eaten);
  $('mealTotal').textContent = total ? `${fmt(total)} קק"ל` : 'ריק';
}

let today = null;

async function refreshDay() {
  today = await api(`/api/meals?date=${localDate()}`);
  renderToday(today);
  renderMeals(today);
  return today;
}

async function load() {
  let me;
  let goals;
  try {
    [me, goals] = await Promise.all([api('/api/me'), api('/api/lookups/goals')]);
    await refreshDay();
  } catch (err) {
    if (err.status === 401) { window.location.href = '/login'; return; }
    $('loading').textContent = err.message;
    return;
  }

  $('hello').textContent = `${greeting()}, ${me.name}`;
  $('dateLine').textContent = new Date().toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
  $('goalPill').textContent = `מטרה: ${LABELS.goal[me.goal_name]}`;

  renderFormula(me);
  renderProtein(me, goals);
  renderWeight(me);
  renderActivity(me);
  renderAvoid(me);

  $('loading').hidden = true;
  $('dash').hidden = false;
  Bento.mount($('bento'));

  bindAvoid(me);
  MealLog.init({ getDay: () => today, refresh: refreshDay });
  $('meals').addEventListener('click', (e) => {
    const button = e.target.closest('[data-open]');
    if (button) MealLog.open(button.dataset.open, button.dataset.mode);
  });
}

load();
