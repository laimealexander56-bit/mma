import { RankDefinition, UserProgression, PillarKey } from './types';
import ranksConfig from './config/levels-config.json';

// El catálogo de rangos vive en JSON (./config/levels-config.json) para que
// diseño/producto pueda ajustar nombres, umbrales de XP y mensajes del
// "entrenador" sin tocar código ni redeployar la lógica.
export const RANKS: RankDefinition[] = (ranksConfig as { ranks: RankDefinition[] }).ranks;

function rankSpan(rank: RankDefinition): number | null {
  return rank.maxXP === null ? null : rank.maxXP - rank.minXP + 1;
}

export function getRankByXP(totalXP: number): RankDefinition {
  const found = RANKS.find(
    (r) => totalXP >= r.minXP && (r.maxXP === null || totalXP <= r.maxXP)
  );
  return found ?? RANKS[RANKS.length - 1];
}

export interface RankProgress {
  rank: RankDefinition;
  xpIntoRank: number;
  xpNeededForNextRank: number | null; // null si ya está en "Nivel Topuria"
  progressPercent: number;
}

export function getRankProgress(totalXP: number): RankProgress {
  const rank = getRankByXP(totalXP);
  const xpIntoRank = totalXP - rank.minXP;
  const span = rankSpan(rank);
  const progressPercent = span ? Math.min(100, Math.round((xpIntoRank / span) * 100)) : 100;
  return { rank, xpIntoRank, xpNeededForNextRank: span, progressPercent };
}

/**
 * Curva de nivel por pilar (combate / acondicionamiento / mente-recuperación).
 * Es independiente del rango global: avanza más rápido para dar sensación
 * de progreso constante incluso dentro de un mismo rango "Novato/Guerrero/etc".
 * level(xp) = floor(sqrt(xp / 50)) + 1  →  nivel 2 a los 50xp, nivel 3 a los 200xp, nivel 4 a los 450xp...
 */
export function getPillarLevel(xp: number): number {
  return Math.floor(Math.sqrt(xp / 50)) + 1;
}

export interface XPGainResult {
  previousRankId: number;
  newRankId: number;
  rankedUp: boolean;
  newTotalXP: number;
}

/**
 * Aplica una ganancia de XP a un pilar específico y recalcula rango global y
 * nivel del pilar. Es una función pura: no toca Firestore, así se puede
 * testear con Jest/Vitest sin levantar el emulador.
 */
export function applyXPGain(
  progression: UserProgression,
  pillar: PillarKey,
  xpGained: number
): { progression: UserProgression; result: XPGainResult } {
  if (xpGained <= 0) {
    throw new Error('xpGained debe ser un número positivo.');
  }

  const previousRank = getRankByXP(progression.totalXP);
  const newTotalXP = progression.totalXP + xpGained;
  const newRank = getRankByXP(newTotalXP);
  const newPillarXP = progression.stats[pillar].xp + xpGained;

  const updatedProgression: UserProgression = {
    ...progression,
    totalXP: newTotalXP,
    currentRankId: newRank.id,
    stats: {
      ...progression.stats,
      [pillar]: {
        xp: newPillarXP,
        level: getPillarLevel(newPillarXP),
      },
    },
  };

  return {
    progression: updatedProgression,
    result: {
      previousRankId: previousRank.id,
      newRankId: newRank.id,
      rankedUp: newRank.id !== previousRank.id,
      newTotalXP,
    },
  };
}
