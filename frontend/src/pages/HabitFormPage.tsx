import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api, ApiError } from '../api'
import { useI18n } from '../i18n'

// Known server validation messages, shown in the interface language.
const SERVER_ERRORS: [RegExp, string][] = [
  [/^name required/, 'nameRequired'],
  [/^name too long/, 'errNameTooLong'],
  [/^group_name too long/, 'errGroupTooLong'],
  [/^unit too long/, 'errUnitTooLong'],
  [/^goal_value must be >0/, 'goalGt0'],
  [/^goal_value must be >=0/, 'errGoalGte0'],
  [/^goal_value must be a finite/, 'errGoalFinite'],
  [/^goal_value too high/, 'errGoalTooHigh'],
  [/^goal_value must be [01] for a daily/, 'errGoalDailyBoolean'],
  [/^not found/, 'errHabitNotFound'],
]

export default function HabitFormPage() {
  const { t } = useI18n()
  const errorText = (e: unknown) => {
    if (e instanceof ApiError && e.status === 0) return t('networkError')
    const msg = e instanceof Error ? e.message : String(e)
    const known = SERVER_ERRORS.find(([re]) => re.test(msg))
    return known ? t(known[1]) : msg
  }
  const { id } = useParams()
  const isEdit = !!id
  const nav = useNavigate()
  const [form, setForm] = useState({ name: '', group_name: '', type: 'boolean' as 'boolean' | 'numerical', goal_value: 1, goal_period: 'daily' as 'daily' | 'weekly' | 'monthly', is_negative: false, unit: '' })
  // C10: the goal field keeps the raw text, so it can be cleared and retyped
  const [goalText, setGoalText] = useState('1')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(isEdit)
  const [groups, setGroups] = useState<string[]>([])
  // 1.2: the ref blocks a second submit before React re-renders the disabled button
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)
  const [originalType, setOriginalType] = useState<'boolean' | 'numerical' | null>(null)
  // a daily yes/no goal is fixed: 1, or 0 for a negative habit (C10)
  const goalForced = form.type === 'boolean' && form.goal_period === 'daily'
  const back = isEdit && id ? `/habits/${id}` : '/'
  const cancel = () => {
    // opened directly (no in-app history): nav(-1) would leave the app
    if ((window.history.state?.idx ?? 0) > 0) nav(-1)
    else nav(back)
  }

  useEffect(() => {
    api.listHabits(false).then(habits => {
      const g = Array.from(new Set(habits.map(h => h.group_name).filter(Boolean))).sort()
      setGroups(g)
    }).catch(()=>{})
    if (id) {
      api.getHabit(id).then(h => {
        setForm({ name: h.name, group_name: h.group_name, type: h.type, goal_value: h.goal_value, goal_period: h.goal_period, is_negative: h.is_negative, unit: h.unit || '' })
        setGoalText(String(h.goal_value))
        setOriginalType(h.type)
        setLoading(false)
      }).catch(e => { setError(errorText(e)); setLoading(false) })
    }
  }, [id])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submittingRef.current) return
    setError(null)
    if (!form.name.trim()) { setError(t('nameRequired')); return }
    // C10: a daily yes/no habit has a goal of 1 (positive) or 0 (negative): a higher goal could never succeed
    let goal = form.goal_value
    if (goalForced) goal = form.is_negative ? 0 : 1
    // A7: goal 0 is only meaningful for "negative" habits ("zero slips")
    if (goal < 0 || (goal === 0 && !form.is_negative)) { setError(t('goalGt0')); return }
    if (form.type === 'boolean' && goal > ({ daily: 1, weekly: 7, monthly: 30 })[form.goal_period]) { setError(t('errGoalTooHigh')); return }
    const payload = { ...form, goal_value: goal }
    submittingRef.current = true
    setSubmitting(true)
    try {
      if (isEdit && id) await api.updateHabit(id, payload as any)
      else await api.createHabit(payload as any)
      nav(back)
    } catch (e: unknown) {
      setError(errorText(e))
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  if (loading) return <div className="py-10 text-center">{t('loading')}</div>

  return (
    <div className="max-w-lg mx-auto bg-white rounded shadow p-6">
      <h2 className="font-bold text-lg mb-4">{isEdit ? t('editHabit') : t('createHabit')}</h2>
      {error && <div className="bg-red-100 text-red-700 p-2 rounded mb-3 text-sm">{error}</div>}
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="block text-sm font-medium">{t('name')} {t('required')}</label>
          <input className="w-full border rounded px-3 py-2" maxLength={100} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
        </div>
        <div>
          <label className="block text-sm font-medium">{t('groupLabel')}</label>
          <input list="groups" className="w-full border rounded px-3 py-2" maxLength={100} value={form.group_name} onChange={e => setForm({ ...form, group_name: e.target.value })} placeholder={t('noGroupPlaceholder')} />
          <datalist id="groups">
            {groups.map(g => <option key={g} value={g} />)}
          </datalist>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium">{t('typeLabel')}</label>
            <select className="w-full border rounded px-3 py-2" value={form.type} onChange={e => setForm({ ...form, type: e.target.value as any })}>
              <option value="boolean">{t('boolean')}</option>
              <option value="numerical">{t('numerical')}</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium">{t('goal')}</label>
            <input type="number" step="any" min={0} className="w-full border rounded px-3 py-2 disabled:bg-gray-100 disabled:text-gray-500" disabled={goalForced} title={goalForced ? t('goalForcedHint') : undefined} value={goalForced ? (form.is_negative ? '0' : '1') : goalText} onChange={e => { setGoalText(e.target.value); setForm({ ...form, goal_value: parseFloat(e.target.value) || 0 }) }} />
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium">{t('period')}</label>
          <select className="w-full border rounded px-3 py-2" value={form.goal_period} onChange={e => setForm({ ...form, goal_period: e.target.value as any })}>
            <option value="daily">{t('dailyLong')}</option>
            <option value="weekly">{t('weeklyLong')}</option>
            <option value="monthly">{t('monthlyLong')}</option>
          </select>
        </div>
        {isEdit && originalType === 'numerical' && form.type === 'boolean' && (
          <div className="bg-yellow-50 text-yellow-800 border border-yellow-200 p-2 rounded text-sm" role="alert">{t('typeChangeWarning')}</div>
        )}
        {form.type === 'numerical' && (
          <div>
            <label className="block text-sm font-medium">{t('unitOptional')}</label>
            <input className="w-full border rounded px-3 py-2" maxLength={20} value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} placeholder={t('unitPlaceholder')} />
          </div>
        )}
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={form.is_negative} onChange={e => {
            const checked = e.target.checked
            const goal = checked ? 0 : (form.goal_value === 0 ? 1 : form.goal_value)
            setForm({ ...form, is_negative: checked, goal_value: goal })
            setGoalText(String(goal))
          }} />
          <span className="text-sm">{t('negativeHabit')}</span>
        </label>
        <div className="flex gap-2">
          <button type="submit" disabled={submitting} className="bg-green-600 text-white px-4 py-2 rounded hover:bg-green-700 disabled:opacity-50">{isEdit ? t('save') : t('create')}</button>
          <button type="button" onClick={cancel} className="border px-4 py-2 rounded">{t('cancel')}</button>
        </div>
      </form>
    </div>
  )
}
