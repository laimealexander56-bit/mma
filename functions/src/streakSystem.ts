import { StreakData } from './types';

function toDateOnly(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

function diffInDays(fromISO: string, toISO: string): number {
  const ms = toDateOnly(toISO).getTime() - toDateOnly(fromISO).getTime();
  return Math.round(ms / (1000 * 60 * 60 * 24));
}

export interface StreakUpdateResult {
  streak: StreakData;
  streakBroken: boolean;
  usedFreeze: boolean;
}

/**
 * Calcula la nueva racha cuando el usuario completa una actividad en `today`
 * (formato YYYY-MM-DD). Reglas:
 *  - Mismo día que la última actividad → no cambia nada (evita inflar la
 *    racha entrenando varias veces el mismo día).
 *  - Día consecutivo (+1) → suma 1 a la racha.
 *  - Salto de 2 días y tiene un "freeze" disponible → consume el freeze y
 *    mantiene la racha viva (perdón por un día de descanso forzado).
 *  - Cualquier otro caso → la racha se reinicia a 1.
 */
export function updateStreak(streak: StreakData, today: string): StreakUpdateResult {
  if (streak.lastActivityDate === today) {
    return { streak, streakBroken: false, usedFreeze: false };
  }

  const gap = diffInDays(streak.lastActivityDate, today);

  if (gap === 1) {
    const updatedDays = streak.currentStreakDays + 1;
    return {
      streak: {
        ...streak,
        currentStreakDays: updatedDays,
        longestStreakDays: Math.max(streak.longestStreakDays, updatedDays),
        lastActivityDate: today,
      },
      streakBroken: false,
      usedFreeze: false,
    };
  }

  if (gap === 2 && streak.freezesAvailable > 0) {
    const updatedDays = streak.currentStreakDays + 1;
    return {
      streak: {
        ...streak,
        currentStreakDays: updatedDays,
        longestStreakDays: Math.max(streak.longestStreakDays, updatedDays),
        lastActivityDate: today,
        freezesAvailable: streak.freezesAvailable - 1,
      },
      streakBroken: false,
      usedFreeze: true,
    };
  }

  return {
    streak: {
      ...streak,
      currentStreakDays: 1,
      lastActivityDate: today,
    },
    streakBroken: gap !== 0,
    usedFreeze: false,
  };
}
