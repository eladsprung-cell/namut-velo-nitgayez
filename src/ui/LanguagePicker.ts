// First-launch language picker (shown before the rest of the UI is built).
import { APP_NAME_HTML, LANGS, deviceLang, type Lang } from '../core/config';

const LABELS: Record<Lang, { name: string; title: string }> = {
  he: { name: 'עברית', title: 'בחר שפה' },
  en: { name: 'English', title: 'Choose a language' },
};

export function pickLanguage(root: HTMLElement): Promise<Lang> {
  const guess = deviceLang();
  const order = [guess, ...LANGS.filter((l) => l !== guess)];
  const el = document.createElement('div');
  el.className = 'screen dim';
  el.id = 'lang';
  el.innerHTML = `
    <div class="panel lang-panel">
      <div class="lang-logo">🏃‍♂️</div>
      <h1 class="lang-title">${APP_NAME_HTML}</h1>
      <h2 dir="rtl">${LABELS.he.title}</h2>
      <h2 dir="ltr">${LABELS.en.title}</h2>
      ${order.map((l) => `<button class="btn big" data-lang="${l}" dir="${l === 'he' ? 'rtl' : 'ltr'}">${LABELS[l].name}</button>`).join('')}
    </div>`;
  root.appendChild(el);
  return new Promise((resolve) => {
    el.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((b) =>
      b.addEventListener('click', () => { el.remove(); resolve(b.dataset.lang as Lang); }));
  });
}
