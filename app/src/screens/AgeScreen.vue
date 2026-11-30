<script setup lang="ts">
import { computed } from 'vue';
import BackHeader from '../components/BackHeader.vue';
import { babyAge, NEONATAL_DAYS, plural } from '../domain/age';
import { hhmm } from '../domain/format';
import { now, session, week } from '../state/session';

const birth = computed(() => session.family?.birthAt ?? null);
const a = computed(() => (birth.value ? babyAge(birth.value, now.value) : null));
const born = computed(() =>
  birth.value
    ? `${birth.value.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })} в ${hhmm(birth.value)}`
    : ''
);
const n = (v: number) => v.toLocaleString('ru-RU');
const units = computed(() => {
  const x = a.value;
  if (!x) return [];
  return [
    { v: n(x.days), l: plural(x.days, ['день', 'дня', 'дней']) },
    { v: n(x.totalHours), l: plural(x.totalHours, ['час', 'часа', 'часов']) },
    { v: x.weekDays ? `${x.weeks} и ${x.weekDays} дн.` : String(x.weeks), l: plural(x.weeks, ['неделя', 'недели', 'недель']) },
    {
      v: x.monthDays ? `${x.months} и ${x.monthDays} дн.` : String(x.months),
      l: plural(x.months, ['месяц', 'месяца', 'месяцев'])
    },
    { v: String(x.years), l: plural(x.years, ['год', 'года', 'лет']) },
    { v: n(x.totalMinutes), l: plural(x.totalMinutes, ['минута', 'минуты', 'минут']) }
  ];
});
const avg = computed(() => {
  const days = week.value.slice(0, 6).filter((d) => d.feedings > 0);
  if (!days.length) return null;
  return {
    ml: Math.round(days.reduce((s, d) => s + d.ml, 0) / days.length),
    feeds: Math.round(days.reduce((s, d) => s + d.feedings, 0) / days.length)
  };
});
</script>

<template>
  <main class="screen">
    <BackHeader title="Возраст малыша" />
    <template v-if="a">
      <section class="card">
        <span class="label">Родился {{ born }}</span>
        <span class="big">{{ a.days }} {{ plural(a.days, ['день', 'дня', 'дней']) }} {{ a.hours }} ч</span>
        <span class="sub"
          >{{ a.weeks }} {{ plural(a.weeks, ['неделя', 'недели', 'недель']) }} и {{ a.weekDays }}
          {{ plural(a.weekDays, ['день', 'дня', 'дней']) }}</span
        >
      </section>
      <div class="grid">
        <div v-for="u in units" :key="u.l" class="tile">
          <span class="v tabular">{{ u.v }}</span
          ><span class="label">{{ u.l }}</span>
        </div>
      </div>
      <section class="card">
        <div class="per">
          <b>{{ a.neonatal ? 'Новорождённый' : 'Грудной возраст' }}</b>
          <span v-if="a.neonatal" class="label">день {{ a.dayOfLife }} из {{ NEONATAL_DAYS }}</span>
        </div>
        <div v-if="a.neonatal" class="track">
          <div class="fill" :style="{ width: (a.dayOfLife / NEONATAL_DAYS) * 100 + '%' }"></div>
        </div>
        <span class="label">
          Период новорождённости — первые 28 дней жизни (<a
            href="https://www.who.int/health-topics/newborn-health"
            target="_blank"
            rel="noopener"
            >ВОЗ</a
          >). Дальше — грудной возраст, до 1 года.
        </span>
      </section>
      <section v-if="avg" class="card">
        <b>Кормление на этой неделе</b>
        <span class="label">В среднем {{ avg.ml }} мл в сутки, {{ avg.feeds }} кормлений.</span>
      </section>
    </template>
    <p v-else class="label">Дата рождения не указана — её можно задать в настройках.</p>
  </main>
</template>

<style scoped>
.sub {
  font-size: 15px;
  color: var(--text-2);
}
.grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.tile {
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
}
.v {
  font-size: 22px;
  font-weight: 800;
}
.per {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}
.track {
  height: 6px;
  border-radius: 3px;
  background: var(--track);
  overflow: hidden;
}
.fill {
  height: 6px;
  border-radius: 3px;
  background: var(--accent);
}
</style>
