import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { applyXPGain, getRankProgress } from './levelSystem';
import { updateStreak } from './streakSystem';
import { PillarKey, UserDocument, ChallengeDefinition } from './types';
import challengesConfig from './config/daily-challenges-catalog.json';

initializeApp();
const db = getFirestore();

const CHALLENGES = (challengesConfig as { challenges: ChallengeDefinition[] }).challenges;

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

interface RegisterWorkoutInput {
  pillar: PillarKey;
  xpGained: number;
}

/**
 * El cliente llama a esta función al terminar un entrenamiento: shadowboxing,
 * un circuito HIIT, una sesión de reflejos, etc. Toda la suma de XP pasa por
 * aquí (transacción) para que nadie pueda escribir su propio XP directamente
 * en Firestore desde el celular.
 */
export const registerWorkoutCompletion = onCall<RegisterWorkoutInput>(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Debes iniciar sesión para registrar tu entrenamiento.');
  }

  const { pillar, xpGained } = request.data;
  if (!pillar || typeof xpGained !== 'number' || xpGained <= 0) {
    throw new HttpsError('invalid-argument', 'pillar y xpGained (positivo) son obligatorios.');
  }

  const userRef = db.collection('users').doc(request.auth.uid);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(userRef);
    if (!snap.exists) {
      throw new HttpsError('not-found', 'No se encontró el perfil del usuario.');
    }

    const userDoc = snap.data() as UserDocument;
    const { progression, result } = applyXPGain(userDoc.progression, pillar, xpGained);
    const { streak } = updateStreak(progression.streak, todayISO());
    progression.streak = streak;

    tx.update(userRef, {
      progression,
      lastWorkoutAt: Timestamp.now(),
    });

    return {
      rankedUp: result.rankedUp,
      newRankId: result.newRankId,
      newTotalXP: result.newTotalXP,
      streak,
    };
  });
});

/**
 * Devuelve un resumen listo para pintar en la pantalla de perfil/progresión:
 * rango actual, % de avance al siguiente rango, racha y reto del día.
 */
export const getProfileSummary = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Debes iniciar sesión.');
  }

  const snap = await db.collection('users').doc(request.auth.uid).get();
  if (!snap.exists) {
    throw new HttpsError('not-found', 'No se encontró el perfil del usuario.');
  }

  const userDoc = snap.data() as UserDocument;
  const rankProgress = getRankProgress(userDoc.progression.totalXP);

  return {
    profile: userDoc.profile,
    rankProgress,
    streak: userDoc.progression.streak,
    dailyChallenge: userDoc.dailyChallenge,
  };
});

/**
 * Marca el reto diario como completado y entrega su recompensa de XP.
 */
export const completeDailyChallenge = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Debes iniciar sesión.');
  }

  const userRef = db.collection('users').doc(request.auth.uid);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(userRef);
    if (!snap.exists) {
      throw new HttpsError('not-found', 'No se encontró el perfil del usuario.');
    }

    const userDoc = snap.data() as UserDocument;
    const challenge = userDoc.dailyChallenge;

    if (!challenge || challenge.completed) {
      throw new HttpsError('failed-precondition', 'No hay un reto diario pendiente para completar.');
    }

    const definition = CHALLENGES.find((c) => c.id === challenge.challengeId);
    const pillar: PillarKey = definition?.pillar ?? 'combat';

    const { progression } = applyXPGain(userDoc.progression, pillar, challenge.xpReward);
    const { streak } = updateStreak(progression.streak, todayISO());
    progression.streak = streak;

    tx.update(userRef, {
      progression,
      'dailyChallenge.completed': true,
    });

    return { xpAwarded: challenge.xpReward, streak };
  });
});

/**
 * Cron diario (5:00 AM hora Chile) que asigna un reto aleatorio a cada
 * usuario. Para el MVP recorre toda la colección; en producción conviene
 * paginar o limitarlo a usuarios con actividad reciente, y dividir en
 * batches de 500 (límite de Firestore) si la base de usuarios crece.
 */
export const assignDailyChallenges = onSchedule(
  { schedule: '0 5 * * *', timeZone: 'America/Santiago' },
  async () => {
    const today = todayISO();
    const usersSnap = await db.collection('users').get();

    const batch = db.batch();
    usersSnap.forEach((doc) => {
      const random = CHALLENGES[Math.floor(Math.random() * CHALLENGES.length)];
      batch.update(doc.ref, {
        dailyChallenge: {
          challengeId: random.id,
          assignedDate: today,
          completed: false,
          xpReward: random.xpReward,
        },
      });
    });

    await batch.commit();
  }
);
