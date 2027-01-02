import { clampSkill, START_SKILL } from '../sim/bot';

/** мастерство «подстраивающегося» бота переживает перезапуск игры */
const KEY = 'chess-front-bot-skill';
let cached: number | null = null;

export function loadSkill(): number {
  if (cached !== null) return cached;
  try { cached = clampSkill(Number(localStorage.getItem(KEY) ?? START_SKILL)); } catch { cached = START_SKILL; }
  return cached;
}

/** вызывается каждый кадр, поэтому пишет только при изменении */
export function saveSkill(skill: number) {
  if (skill === cached) return;
  cached = skill;
  try { localStorage.setItem(KEY, String(skill)); } catch { /* приватный режим — не сохраняем */ }
}

export const skillName = (s: number) =>
  s < 1.25 ? 'лёгкий' : s < 1.75 ? 'лёгкий с плюсом' : s < 2.5 ? 'средний' : s < 3.5 ? 'сложный' : 'невозможный';
