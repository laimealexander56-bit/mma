/**
 * Tipos compartidos entre Cloud Functions y el cliente (Flutter/React Native).
 * Lo ideal a futuro es publicarlos en un paquete npm interno o generar el
 * equivalente en Dart, para tener un único "contrato" de datos en todo el stack.
 */

export type PillarKey = 'combat' | 'conditioning' | 'mindRecovery';

export interface PillarStat {
  xp: number;
  level: number;
}

export interface StreakData {
  currentStreakDays: number;
  longestStreakDays: number;
  lastActivityDate: string; // formato YYYY-MM-DD
  freezesAvailable: number;
}

export interface PhysicalData {
  weightKg: number | null;
  heightCm: number | null;
  weightClass: string | null;
}

export interface UserProfile {
  userId: string;
  displayName: string;
  email: string;
  avatarUrl: string | null;
  createdAt: string;
  physicalData: PhysicalData;
}

export interface UserProgression {
  totalXP: number;
  currentRankId: number;
  streak: StreakData;
  stats: Record<PillarKey, PillarStat>;
}

export interface DailyChallengeAssignment {
  challengeId: string;
  assignedDate: string;
  completed: boolean;
  xpReward: number;
}

export interface UserDocument {
  profile: UserProfile;
  progression: UserProgression;
  dailyChallenge: DailyChallengeAssignment | null;
  achievements: string[];
}

export interface RankDefinition {
  id: number;
  name: string;
  minXP: number;
  maxXP: number | null; // null = rango máximo, sin techo (Nivel Topuria)
  badgeIcon: string;
  colorHex: string;
  trainerMessage: string;
  unlocks: string[];
}

export interface ChallengeDefinition {
  id: string;
  title: string;
  pillar: PillarKey;
  difficulty: 'facil' | 'media' | 'dificil';
  type: 'reps' | 'duration' | 'completion';
  target: number;
  unit: string;
  xpReward: number;
  description: string;
}
