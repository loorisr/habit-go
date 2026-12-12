import { useState } from 'react'
import type { Entry, Habit } from '../api'
import { localDateStr } from '../api'
import { useI18n } from '../i18n'
import { getHabitIntensity } from '../lib/habitIntensity'

type Props = {
  habit: Habit
  entries: Entry[]
  onEdit: (date: string, current?: number) => void
}

export default function Calendar({ habit, entries, onEdit }: Props) {
  const { t, lang } = useI18n()
  const [cur, setCur] = useState(() => {
    const d = new Date()
    d.setDate(1)
    return d
  })
  const year = cur.getFullYear()
  const month = cur.getMonth()
  const first = new Date(year, month, 1)
  const last = new Date(year, month + 1, 0)
  const startWeekDay = (first.getDay() + 6) % 7 // Monday 0
  const daysInMonth = last.getDate()

  const map = new Map(entries.map(e => [e.date, e.value]))

  const cells: (string | null)[] = []
  for (let i = 0; i < startWeekDay; i++) cells.push(null)
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(year, month, d)
    cells.push(localDateStr(dt))
  }

  const todayStr = localDateStr(new Date())

  return (
    <div className="bg-white rounded shadow p-4">
      <div className="flex items-center justify-between mb-3">
        <button onClick={() => setCur(new Date(year, month - 1, 1))} className="px-2 py-1 border rounded">‹</button>
        <div className="font-semibold capitalize">{cur.toLocaleDateString(lang === 'en' ? 'en-US' : 'fr-FR', { month: 'long', year: 'numeric' })}</div>
        <button onClick={() => setCur(new Date(year, month + 1, 1))} className="px-2 py-1 border rounded">›</button>
      </div>
      <button onClick={() => { const d=new Date(); d.setDate(1); setCur(d) }} className="text-xs text-green-600 mb-2">{t('todayBtn')}</button>
      <div className="grid grid-cols-7 gap-1 text-xs">
        {[t('mon'),t('tue'),t('wed'),t('thu'),t('fri'),t('sat'),t('sun')].map(d => <div key={d} className="text-center text-gray-400 py-1">{d}</div>)}
        {cells.map((date, idx) => {
          if (date === null) return <div key={idx} />
          const val = map.get(date)
          const isToday = date === todayStr
          // no entries in the future (dates are YYYY-MM-DD, so string order is date order)
          const isFuture = date > todayStr
          return (
            <button
              key={date}
              disabled={isFuture}
              onClick={() => onEdit(date, val)}
              title={val !== undefined ? `${date}: ${val}` : date}
              className={`h-10 rounded flex flex-col items-center justify-center border ${getHabitIntensity(habit, val)} ${isToday ? 'ring-2 ring-green-400' : ''} disabled:opacity-40 disabled:cursor-not-allowed`}
            >
              <span className="text-[11px]">{date.slice(8)}</span>
              {val !== undefined && <span className="text-[10px] font-semibold">{habit.type==='boolean' ? (val>=1?'✓':'-') : val}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
