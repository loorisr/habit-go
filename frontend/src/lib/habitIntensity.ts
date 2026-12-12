import type { Habit } from '../api'

const EMPTY = 'bg-gray-100 text-gray-300 hover:bg-gray-200 border-gray-200'
const GOOD = 'bg-green-200 text-green-900 hover:bg-green-300 border-green-300'
const OVER = 'bg-orange-300 text-orange-900 hover:bg-orange-400 border-orange-400'
const BAD = 'bg-red-500 text-white hover:bg-red-600 border-red-600'

const PERIOD_DAYS: Record<Habit['goal_period'], number> = { daily: 1, weekly: 7, monthly: 30 }

/** The share of the goal that one day should cover: 35 km/week -> 5 km/day (1.1). */
export function dailyGoal(habit: Habit): number {
  return habit.goal_value / (PERIOD_DAYS[habit.goal_period] ?? 1)
}

/**
 * Shared intensity helper — used by Calendar (detail) and HabitTable (main page).
 * A single day is judged against the daily share of the goal, so a weekly or monthly
 * habit on pace looks the same as a daily one. Returns Tailwind classes.
 */
export function getHabitIntensity(habit: Habit, value: number | undefined): string {
  if (value === undefined) return EMPTY
  if (habit.is_negative) {
    if (habit.type === 'boolean') {
      // a slip is red when nothing is allowed, orange when the period allows a few
      if (value < 1) return GOOD
      return habit.goal_period === 'daily' || habit.goal_value <= 0 ? BAD : OVER
    }
    // green while within the daily allowance, orange when over it, red when well over it
    // (or when the allowance is zero)
    const limit = dailyGoal(habit)
    if (value <= limit) return GOOD
    if (limit <= 0 || value > limit * 1.5) return BAD
    return OVER
  }
  if (habit.type === 'boolean' && habit.goal_period === 'daily') {
    return value >= 1 ? 'bg-green-500 text-white hover:bg-green-600 border-green-600' : EMPTY
  }
  // a yes/no habit on a weekly or monthly goal: a "yes" day is a full day
  const target = habit.type === 'boolean' ? Math.min(1, dailyGoal(habit)) : dailyGoal(habit)
  const ratio = target > 0 ? Math.min(value / target, 1) : 0
  if (ratio >= 1) return 'bg-green-500 text-white hover:bg-green-600 border-green-600'
  if (ratio >= 0.66) return 'bg-green-300 text-green-900 hover:bg-green-400 border-green-400'
  if (ratio >= 0.33) return GOOD
  if (ratio > 0) return 'bg-green-100 text-green-800 hover:bg-green-200 border-green-200'
  return EMPTY
}

// C4: no floating-point noise in the UI (3.3000000000000003 -> 3.3)
export function formatNum(n: number, lang?: string): string {
  const r = Math.round(n * 100) / 100
  return lang ? r.toLocaleString(lang === 'en' ? 'en-US' : 'fr-FR', { maximumFractionDigits: 2 }) : String(r)
}

export function formatProgressPct(p: number): { display: string; actual: number } {
  const r = Math.round(p)
  if (r < 0) return { display: `0%`, actual: r }
  return { display: `${r}%`, actual: r }
}
