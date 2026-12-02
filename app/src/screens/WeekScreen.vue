<script setup lang="ts">
import { computed, ref } from 'vue';
import BottomNav from '../components/BottomNav.vue';
import { downloadCsv, exportError } from '../data/exportCsv';
import { uid, week } from '../state/session';

const DAY = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const range = computed(() => {
  const f = week.value[0]?.date;
  const l = week.value[6]?.date;
  if (!f || !l) return '';
  const fmt = (d: Date) => d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  return `${fmt(f)} – ${fmt(l)}`;
});
// Среднее — по прошедшим полным дням с записями (сегодня неполный).
const full = computed(() => week.value.slice(0, 6).filter((d) => d.feedings > 0));
const avgMl = computed(() => (full.value.length ? Math.round(full.value.reduce((s, d) => s + d.ml, 0) / full.value.length) : 0));
const avgFeeds = computed(() =>
  full.value.length ? (full.value.reduce((s, d) => s + d.feedings, 0) / full.value.length).toFixed(1).replace('.', ',') : '0'
);
const max = computed(() => Math.max(1, ...week.value.map((d) => d.ml)));
const bars = computed(() =>
  week.value.map((d, i) => ({
    key: d.date.toISOString(),
    day: i === 6 ? 'Сег.' : DAY[d.date.getDay()]!,
    ml: d.ml,
    h: Math.round((d.ml / max.value) * 140),
    today: i === 6
  }))
);
const rows = computed(() =>
  [...week.value].reverse().map((d, i) => ({
    key: d.date.toISOString(),
    day: i === 0 ? 'Сегодня' : `${DAY[d.date.getDay()]}, ${d.date.getDate()}`,
    ...d
  }))
);
const busy = ref(false);
const csvError = ref('');
async function exportCsv() {
  busy.value = true;
  csvError.value = '';
  try {
    await downloadCsv(uid());
  } catch (e) {
    csvError.value = exportError(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main class="screen with-nav">
    <header class="col">
      <span class="label">{{ range }}</span>
      <h1 class="title">Неделя</h1>
    </header>

    <div class="two">
      <div class="tile">
        <span class="v">{{ avgMl }} мл</span><span class="label">в среднем за день</span>
      </div>
      <div class="tile">
        <span class="v">{{ avgFeeds }}</span><span class="label">кормлений в день</span>
      </div>
    </div>

    <section class="card">
      <span class="label">Мл по дням</span>
      <div class="chart" role="img" :aria-label="'Мл по дням: ' + bars.map((b) => `${b.day} ${b.ml}`).join(', ')">
        <div v-for="b in bars" :key="b.key" class="bar-col">
          <span class="bv tabular">{{ b.ml }}</span>
          <div class="bar" :class="{ today: b.today }" :style="{ height: b.h + 'px' }"></div>
          <span class="bd" :class="{ today: b.today }">{{ b.day }}</span>
        </div>
      </div>
      <span class="label">Сегодня — пока неполный день</span>
    </section>

    <table class="tbl">
      <thead>
        <tr>
          <th scope="col">День</th>
          <th scope="col">Корм.</th>
          <th scope="col">Мл</th>
          <th scope="col"><abbr title="Минут у груди">Грудь</abbr></th>
          <th scope="col">К / П</th>
          <th scope="col">Лек.</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in rows" :key="r.key">
          <th scope="row">{{ r.day }}</th>
          <td>{{ r.feedings }}</td>
          <td>{{ r.ml }}</td>
          <td>{{ Math.floor(r.breastSec / 60) }}</td>
          <td>{{ r.poop }} / {{ r.pee }}</td>
          <td>{{ r.medicines }}</td>
        </tr>
      </tbody>
    </table>

    <button type="button" class="link-btn" :disabled="busy" @click="exportCsv">
      {{ busy ? 'Готовлю файл…' : 'Выгрузить все записи в файл' }}
    </button>
    <p v-if="csvError" class="csv-err" role="alert">{{ csvError }}</p>
    <BottomNav />
  </main>
</template>

<style scoped>
.csv-err {
  margin: 0;
  color: var(--danger);
  font-size: 14px;
  text-align: center;
}
.col {
  display: flex;
  flex-direction: column;
}
.two {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.tile {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
}
.v {
  font-size: 24px;
  font-weight: 800;
}
.chart {
  height: 190px;
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 8px;
  align-items: end;
}
.bar-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}
.bv {
  font-size: 11px;
  color: var(--text-2);
}
.bar {
  width: 100%;
  min-height: 2px;
  border-radius: 8px 8px 4px 4px;
  background: var(--accent);
}
.bar.today {
  background: var(--soft-border);
}
.bd {
  font-size: 12px;
  color: var(--muted);
  font-weight: 600;
}
.bd.today {
  color: var(--link);
}
.tbl {
  width: 100%;
  border-collapse: collapse;
  font-size: 15px;
  font-variant-numeric: tabular-nums;
}
.tbl th,
.tbl td {
  padding: 10px 4px;
  border-top: 1px solid var(--border);
  text-align: right;
}
.tbl abbr {
  text-decoration: none;
}
.tbl thead th {
  font-size: 12px;
  color: var(--muted);
  font-weight: 600;
  border-top: 0;
}
.tbl th[scope='row'],
.tbl thead th:first-child {
  text-align: left;
}
.tbl th[scope='row'] {
  font-weight: 600;
}
</style>
