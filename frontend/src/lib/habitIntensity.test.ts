import { describe, it, expect } from 'vitest'
import { getHabitIntensity, formatNum } from './habitIntensity'
import type { Habit } from '../api'

const base: Habit = {
  id: 'h', name: 'h', group_name: '', type: 'numerical', goal_value: 4, goal_period: 'daily',
  is_negative: false, unit: '', archived_at: null, created_at: '', updated_at: '',
}

describe('getHabitIntensity', () => {
  it('shows empty cells for no value', () => {
    expect(getHabitIntensity(base, undefined)).toContain('bg-gray-100')
  })

  it('grades positive numerical habits by ratio to the goal', () => {
    expect(getHabitIntensity(base, 4)).toContain('bg-green-500')
    expect(getHabitIntensity(base, 1)).toContain('bg-green-100')
  })

  it('negative boolean: a slip is red, no slip is green', () => {
    const neg = { ...base, type: 'boolean' as const, is_negative: true, goal_value: 0 }
    expect(getHabitIntensity(neg, 0)).toContain('bg-green-200')
    expect(getHabitIntensity(neg, 1)).toContain('bg-red-500')
  })

  it('negative habit with goal 0 does not divide by zero', () => {
    const neg = { ...base, is_negative: true, goal_value: 0 }
    expect(getHabitIntensity(neg, 2)).toContain('bg-red-500')
  })
})

describe('getHabitIntensity — 1.1', () => {
  it('negative numerical: under the limit is green, over it orange, far over it red', () => {
    const coffee = { ...base, is_negative: true, goal_value: 3 }
    expect(getHabitIntensity(coffee, 2)).toContain('bg-green-200')
    expect(getHabitIntensity(coffee, 3)).toContain('bg-green-200')
    expect(getHabitIntensity(coffee, 4)).toContain('bg-orange-300')
    expect(getHabitIntensity(coffee, 5)).toContain('bg-red-500')
  })

  it('negative with goal 0: any amount is a slip', () => {
    const none = { ...base, is_negative: true, goal_value: 0 }
    expect(getHabitIntensity(none, 0)).toContain('bg-green-200')
    expect(getHabitIntensity(none, 0.5)).toContain('bg-red-500')
  })

  it('weekly positive goal is judged against its daily share', () => {
    const run = { ...base, goal_value: 35, goal_period: 'weekly' as const }
    expect(getHabitIntensity(run, 5)).toContain('bg-green-500')
    expect(getHabitIntensity(run, 2)).toContain('bg-green-200')
  })

  it('weekly negative allowance is judged against its daily share', () => {
    const drinks = { ...base, is_negative: true, goal_value: 7, goal_period: 'weekly' as const }
    expect(getHabitIntensity(drinks, 1)).toContain('bg-green-200')
    expect(getHabitIntensity(drinks, 2)).toContain('bg-red-500')
  })

  it('monthly positive yes/no: a yes day is full green', () => {
    const yoga = { ...base, type: 'boolean' as const, goal_value: 8, goal_period: 'monthly' as const }
    expect(getHabitIntensity(yoga, 1)).toContain('bg-green-500')
    expect(getHabitIntensity(yoga, 0)).toContain('bg-gray-100')
  })

  it('weekly negative yes/no with an allowance: a slip is orange', () => {
    const sweets = { ...base, type: 'boolean' as const, is_negative: true, goal_value: 2, goal_period: 'weekly' as const }
    expect(getHabitIntensity(sweets, 1)).toContain('bg-orange-300')
  })
})

describe('formatNum', () => {
  it('uses the decimal separator of the language', () => {
    expect(formatNum(3.5, 'fr')).toBe('3,5')
    expect(formatNum(3.5, 'en')).toBe('3.5')
  })

  it('removes floating point noise', () => {
    expect(formatNum(3.3000000000000003)).toBe('3.3')
    expect(formatNum(2)).toBe('2')
    expect(formatNum(0.125)).toBe('0.13')
  })
})
