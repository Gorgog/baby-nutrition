// Три темы (решение design-v1): выбор хранится на этом телефоне, по умолчанию зелёная.
import { ref } from 'vue';

export type ThemeId = 'green' | 'orange' | 'blue';

export const THEMES: Record<ThemeId, { label: string; vars: Record<string, string> }> = {
  green: {
    label: 'Зелёная',
    vars: {
      '--bg': '#F2F5EF',
      '--card': '#FFFFFF',
      '--border': '#DCE4D5',
      '--text': '#1D2820',
      '--text-2': '#3B4A3F',
      '--muted': '#5A685D',
      '--accent': '#2B7458',
      '--on-accent': '#FFFFFF',
      '--soft': '#E3F0E9',
      '--soft-border': '#9CC7B3',
      '--link': '#2B7458',
      '--track': '#E3EADD'
    }
  },
  orange: {
    label: 'Оранжевая',
    vars: {
      '--bg': '#FBF6EF',
      '--card': '#FFFFFF',
      '--border': '#EFE4D6',
      '--text': '#2A211A',
      '--text-2': '#574A3F',
      '--muted': '#7A6A5C',
      '--accent': '#F2A86F',
      '--on-accent': '#3A1C06',
      '--soft': '#FBEBDD',
      '--soft-border': '#E8C29E',
      '--link': '#B0541A',
      '--track': '#F3E8DA'
    }
  },
  blue: {
    label: 'Голубая',
    vars: {
      '--bg': '#F3F6FA',
      '--card': '#FFFFFF',
      '--border': '#DDE5EF',
      '--text': '#17202B',
      '--text-2': '#3A4656',
      '--muted': '#5B6878',
      '--accent': '#2F6FE4',
      '--on-accent': '#FFFFFF',
      '--soft': '#E3EEF8',
      '--soft-border': '#A9C3EE',
      '--link': '#2F6FE4',
      '--track': '#E4EBF5'
    }
  }
};

const KEY = 'bn-theme';

function load(): ThemeId {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'orange' || v === 'blue' ? v : 'green';
  } catch {
    return 'green';
  }
}

export const theme = ref<ThemeId>(load());

export function applyTheme(id: ThemeId) {
  theme.value = id;
  const root = document.documentElement;
  for (const [k, v] of Object.entries(THEMES[id].vars)) root.style.setProperty(k, v);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEMES[id].vars['--bg']!);
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* приватный режим — тема просто не запомнится */
  }
}
