export type TrainingMode = 'general' | 'powerlifting' | 'hypertrophy';
export type Experience = 'beginner' | 'intermediate' | 'advanced';
export type DayType = 'training' | 'rest' | 'active_recovery';

export interface Lifts {
  squat: number;
  bench: number;
  deadlift: number;
  ohp: number;
}

export interface UserProfile {
  name: string;
  mode: TrainingMode;
  lifts: Lifts;
  trainingDaysPerWeek: number;
  experience: Experience;
  weakPoints: string[];
  createdAt: string;
}

export interface Exercise {
  name: string;
  sets: number;
  reps: string;
  rpe: number;
  rest: string;
  weightHint: string;
  notes: string;
}

export interface DayPlan {
  dayNumber: number;
  date: string;
  label: string;
  type: DayType;
  exercises: Exercise[];
  coachRant: string;
  completed: boolean;
  adapted: boolean;
}

export interface WeekPlan {
  weekId: string;
  startDate: string;
  blockWeek: number;
  openingRant: string;
  weeklyObjective: string;
  days: DayPlan[];
  originalDays: DayPlan[];
}

export interface CheckIn {
  date: string;
  dayNumber: number;
  cooked: number;
  sleep: number;
  sorenessRaw: string;
  sorenessCount: number;
  completedYesterday: boolean;
  freetext: string;
  repResponse: string;
  fatigueScore: number;
}

export interface WeekSummary {
  weekId: string;
  startDate: string;
  blockWeek: number;
  avgFatigueScore: number;
  daysCompleted: number;
  daysPlanned: number;
  deloadTriggered: boolean;
  aiSummary: string;
}

export interface DeloadSignals {
  rollingFatigueHigh: boolean;
  rollingFatigueValue: number;
  consecutiveHighDays: number;
  blockFatigueTrending: boolean;
  blockWeekCounter: number;
  weeklyAverages: number[];
}

export interface UserState {
  telegramId: number;
  profile: UserProfile;
  currentWeek: WeekPlan | null;
  checkIns: CheckIn[];
  weekSummaries: WeekSummary[];
  blockWeekCounter: number;
  onboardingComplete: boolean;
  lastUpdated: string;
}
