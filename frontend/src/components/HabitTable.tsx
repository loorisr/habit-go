import { Link } from 'react-router-dom'
import type { Habit } from '../api'
import { useRef, useState, useMemo } from 'react'
import { useI18n } from '../i18n'
import { getHabitIntensity, formatProgressPct, formatNum } from '../lib/habitIntensity'

type Props = {
  habits: Habit[]
  dates: string[]
  onToggle: (habit: Habit, date: string) => void
  onDecrement: (habit: Habit, date: string) => void
}

function CellValue({ habit, value }: { habit: Habit; value: number | undefined }) {
  const { lang } = useI18n()
  if (value === undefined) return <span>-</span>
  if (habit.type === 'boolean') {
    return value >= 1 ? <span>✓</span> : <span>-</span>
  }
  return <span>{formatNum(value, lang)}</span>
}

export default function HabitTable({ habits, dates, onToggle, onDecrement }: Props) {
  const { t, lang } = useI18n()
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const toggleGroup = (g: string) => {
    setCollapsed(prev => {
      const next = new Set(prev)
      if (next.has(g)) next.delete(g)
      else next.add(g)
      return next
    })
  }
  // Group — memoized (perf: avoids recompute on every render)
  const sortedGroups = useMemo(() => {
    const groups = new Map<string, Habit[]>()
    for (const h of habits) {
      const g = h.group_name?.trim() || t('noGroup')
      if (!groups.has(g)) groups.set(g, [])
      groups.get(g)!.push(h)
    }
    const sorted = Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0]))
    for (const [, list] of sorted) list.sort((a, b) => a.name.localeCompare(b.name))
    return sorted
  }, [habits, t])

  // dates is oldest -> newest and follows the app's day key; columns show today first.
  // 1.7: labels come from the column index, not from the clock, so they match the dates
  // across DST changes and right after midnight.
  const displayDates = [...dates].reverse()
  const dayLabels = [t('today'), t('yesterday'), t('dayMinus2')]

  return (
    <div className="space-y-6">
      {sortedGroups.map(([groupName, list]) => (
        <div key={groupName} className="bg-white rounded shadow overflow-hidden">
          <button onClick={() => toggleGroup(groupName)} aria-expanded={!collapsed.has(groupName)} className="w-full bg-gray-100 px-4 py-2 font-semibold text-sm flex items-center justify-between hover:bg-gray-200 text-left">
            <span>{groupName} <span className="font-normal text-gray-500">({list.length})</span></span>
            <span className="text-gray-500">{collapsed.has(groupName) ? '▸' : '▾'}</span>
          </button>
          {!collapsed.has(groupName) && <div className="overflow-x-auto">
            <table className="w-full text-sm table-fixed" aria-label={groupName}>
              <colgroup>
                <col />
                <col style={{ width: '88px' }} />
                <col style={{ width: '88px' }} />
                <col style={{ width: '88px' }} />
              </colgroup>
              <thead>
                <tr className="text-xs text-gray-500 border-b">
                  <th className="text-left px-4 py-2 sticky left-0 bg-white" scope="col">{t('habit')}</th>
                  {displayDates.map((d, i) => (
                    <th key={d} className="px-2 py-2 text-center whitespace-nowrap w-[88px] min-w-[88px]" scope="col">
                      {dayLabels[i] ?? d}
                      <div className="font-normal text-[11px]">{d}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.map(habit => {
                  const map = new Map(habit.recent_entries?.map(e => [e.date, e.value]))
                  return (
                    <tr key={habit.id} className={`border-b hover:bg-gray-50 ${habit.archived_at ? 'opacity-60' : ''}`}>
                      <td className="px-4 py-2 font-medium sticky left-0 bg-white">
                        <Link to={`/habits/${habit.id}`} className="hover:underline text-green-700 block">
                          {habit.name}
                          {habit.archived_at && <span className="ml-1 text-xs font-normal text-orange-600">({t('archived')})</span>}
                        </Link>
                        {habit.progress && (() => {
                          const pct = formatProgressPct(habit.progress.percentage)
                          const periodKey = habit.progress.period || habit.goal_period
                          const periodLabel = t(periodKey) || periodKey
                          const longKey = `${periodKey}Long`
                          const longLabel = t(longKey)
                          const title = longLabel !== longKey ? longLabel : periodLabel
                          return (
                            <div title={title} className={`mt-1.5 text-xs px-2 py-0.5 rounded inline-block font-mono ${habit.progress.success ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                              {formatNum(habit.progress.current, lang)}{habit.unit && habit.type === 'numerical' ? ' ' + habit.unit : ''} {habit.is_negative ? '≤' : '/'} {formatNum(habit.progress.target, lang)}{habit.unit && habit.type === 'numerical' ? ' ' + habit.unit : ''} • {pct.display} • {periodLabel}
                            </div>
                          )
                        })()}
                      </td>
                      {displayDates.map((date, i) => {
                        const val = map.get(date)
                        return (
                          <td key={date} className="px-2 py-2 w-[88px] min-w-[88px]">
                            <div className="flex justify-center">
                              <CellButton habit={habit} date={date} value={val} isToday={i === 0} onToggle={onToggle} onDecrement={onDecrement} />
                            </div>
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>}
        </div>
      ))}
      {sortedGroups.length === 0 && <div className="text-center text-gray-400 py-10">{t('noHabit')}</div>}
    </div>
  )
}

function CellButton({ habit, date, value, isToday, onToggle, onDecrement }: { habit: Habit; date: string; value: number | undefined; isToday: boolean; onToggle: (h: Habit, d: string) => void; onDecrement: (h: Habit, d: string) => void }) {
  const { t, lang } = useI18n()
  const timerRef = useRef<number | null>(null)
  const longPressTriggered = useRef(false)

  // A4: a press becomes a long press only if the pointer stays still; a scroll (pointercancel)
  // or a move beyond MOVE_TOLERANCE cancels it, so scrolling a table never decrements a cell.
  const LONG_PRESS_MS = 500
  const MOVE_TOLERANCE = 10
  const pressRef = useRef<{ x: number; y: number } | null>(null)

  const cancelPress = () => {
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    timerRef.current = null
    pressRef.current = null
  }

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault()
    // on touch devices the long press already decremented: the context menu must not do it again
    if (!longPressTriggered.current) onDecrement(habit, date)
  }

  const onPointerDown = (e: React.PointerEvent) => {
    longPressTriggered.current = false
    if (e.pointerType === 'mouse' && e.button !== 0) return
    cancelPress()
    pressRef.current = { x: e.clientX, y: e.clientY }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      pressRef.current = null
      longPressTriggered.current = true
      onDecrement(habit, date)
    }, LONG_PRESS_MS)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const p = pressRef.current
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > MOVE_TOLERANCE) cancelPress()
  }
  const onClick = (e: React.MouseEvent) => {
    // detail 0: a click from Enter/Space, never the tail of a long press
    if (e.detail !== 0 && longPressTriggered.current) return
    onToggle(habit, date)
  }

  const ariaLabel = `${habit.name} ${date}: ${value !== undefined ? (habit.type === 'boolean' ? (value >= 1 ? '✓' : '-') : formatNum(value, lang)) : t('emptyCell')}`
  // 1.14: Enter and Space are left to the native button click, which fires once in every
  // browser; handling them here too could toggle twice (Firefox fires click on Space keyup).
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === '-' || e.key === '_' || e.key === 'ArrowDown') {
      e.preventDefault()
      onDecrement(habit, date)
    } else if (e.key === '+' || e.key === '=' || e.key === 'ArrowUp') {
      e.preventDefault()
      onToggle(habit, date)
    }
  }

  return (
    <button
      onClick={onClick}
      onContextMenu={handleContextMenu}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={cancelPress}
      onPointerCancel={cancelPress}
      onPointerLeave={cancelPress}
      onKeyDown={handleKeyDown}
      title={t('cellHint')}
      aria-label={ariaLabel}
      aria-pressed={habit.type === 'boolean' ? (value !== undefined && value >= 1) : undefined}
      tabIndex={0}
      className={`w-14 h-9 rounded border flex items-center justify-center select-none font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-1 ${getHabitIntensity(habit, value)} ${isToday ? 'ring-2 ring-green-400 ring-offset-1' : ''}`}
    >
      <CellValue habit={habit} value={value} />
    </button>
  )
}
