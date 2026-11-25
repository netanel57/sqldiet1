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

async function load() {
  let me;
  try {
    me = await api('/api/me');
  } catch (err) {
    if (err.status === 401) { window.location.href = '/login'; return; }
    $('loading').textContent = err.message;
    return;
  }

  // Nothing is logged yet in this version, so "eaten" is 0
  const eatenKcal = 0;
  const eatenProtein = 0;

  $('hello').textContent = `${greeting()}, ${me.name}`;
  $('dateLine').textContent = new Date().toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
  $('goalPill').textContent = `מטרה: ${LABELS.goal[me.goal_name]}`;

  // today ring
  const left = Math.max(me.target_kcal - eatenKcal, 0);
  $('kcalLeft').textContent = fmt(left);
  $('todayTitle').textContent = `${fmt(eatenKcal)} מתוך ${fmt(me.target_kcal)} קלוריות`;
  const circumference = 2 * Math.PI * 52;
  const ratio = Math.min(eatenKcal / me.target_kcal, 1);
  $('ringBar').style.opacity = ratio > 0 ? 1 : 0;
  requestAnimationFrame(() => { $('ringBar').style.strokeDashoffset = circumference * (1 - ratio); });
  $('proteinLine').textContent = `${fmt(eatenProtein)} מתוך ${fmt(me.target_protein_g)} גרם`;
  requestAnimationFrame(() => { $('proteinBar').style.width = `${Math.min(eatenProtein / me.target_protein_g, 1) * 100}%`; });

  // how the target was calculated
  $('bmr').textContent = fmt(me.bmr);
  $('factor').textContent = me.activity_factor;
  $('tdee').textContent = fmt(me.tdee);
  $('tdee2').textContent = fmt(me.tdee);
  const adj = me.target_kcal - me.tdee;
  $('adjOp').textContent = adj < 0 ? '−' : '+';
  $('adj').textContent = fmt(Math.abs(adj));
  $('adjLabel').textContent = LABELS.goal[me.goal_name];
  $('target').textContent = fmt(me.target_kcal);

  // stats
  $('sKcal').textContent = fmt(me.target_kcal);
  $('sProtein').innerHTML = `${fmt(me.target_protein_g)} <small>גרם</small>`;
  $('sProteinD').textContent = `${(me.target_protein_g / me.weight_kg).toFixed(1)} גרם לכל ק"ג`;
  $('sWeight').innerHTML = `${me.weight_kg} <small>ק"ג</small>`;
  const bmi = me.weight_kg / ((me.height_cm / 100) ** 2);
  $('sBmi').textContent = `BMI ${bmi.toFixed(1)}`;
  $('sActivity').textContent = LABELS.activity[String(me.activity_factor)] || me.activity_factor;
  $('sActivityD').textContent = `מקדם ${me.activity_factor}`;

  // profile
  $('fAge').textContent = me.age;
  $('fHeight').textContent = `${me.height_cm} ס"מ`;
  $('fGender').textContent = me.gender === 'male' ? 'גבר' : 'אישה';

  const chips = [
    ...me.avoidedTags.map((t) => `<span class="chip static">${LABELS.tag[t] || t}</span>`),
    ...me.dislikes.map((k) => `<span class="chip static"><span class="ltr">${k}</span></span>`),
  ];
  $('avoid').innerHTML = chips.length ? chips.join('') : '<span class="hint">אין הגבלות</span>';

  $('loading').hidden = true;
  $('dash').hidden = false;
}

load();
