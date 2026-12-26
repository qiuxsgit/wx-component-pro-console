import { Alert, Button, Input, Select, Spin } from 'antd'
import { useEffect, useState } from 'react'
import { api, errorText, type ApiPath } from '../lib/api'
import type { Dictionaries } from '../lib/mpFiling'
import { fieldError, mask, type Field } from '../lib/mpFilingFields'

export function useDictionaries(path: ApiPath | undefined, keys: (keyof Dictionaries)[]) {
  const [loaded, setLoaded] = useState<{ path: string; data: Partial<Dictionaries> }>()
  const data = loaded && loaded.path === path ? loaded.data : {}
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const missing = keys.filter(k => !data[k]).join(',')
  useEffect(() => {
    if (!path || !missing) return
    const controller = new AbortController()
    setError('')
    void Promise.all(missing.split(',').map(async key => {
      const result = await api<unknown[]>(`${path}/options?key=${key}`, { signal: controller.signal })
      return [key, result ?? []]
    })).then(entries => {
      if (!controller.signal.aborted) setLoaded(old => ({ path, data: { ...(old?.path === path && old.data), ...Object.fromEntries(entries) } }))
    }, cause => { if (!controller.signal.aborted) setError(errorText(cause)) })
    return () => controller.abort()
  }, [path, missing, retry])
  const feedback = path && missing && (error
    ? <Alert type="error" title={'微信选项读取失败。' + error} action={<Button onClick={() => setRetry(n => n + 1)}>重新获取</Button>} />
    : <Spin size="small" />)
  return { data, feedback }
}

export function firstError(scope: HTMLElement | null) {
  const row = scope?.querySelector<HTMLElement>('[data-invalid=true]')
  const el = row?.querySelector<HTMLElement>('input:not([type=hidden]):not([hidden]),textarea,button')
  if (!el) return
  el.focus()
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    row?.animate?.([0, -4, 4, -2, 0].map(x => ({ transform: 'translateX(' + x + 'px)' })), 240)
}

export function Fields({ fields, validate, changed }: { fields: Field[]; validate: boolean; changed: () => void }) {
  return <div className="filing-grid">{fields.map(f => {
    const error = validate && fieldError(f)
    const masked = mask(String(f.value))
    const props = { 'aria-label': f.title, 'aria-invalid': !!error, placeholder: f.hint, status: error ? 'error' as const : undefined }
    return <label key={f.key} data-invalid={!!fieldError(f)} className="filing-field">
      <span>{!f.optional && !f.readOnly && <b>* </b>}{f.title}</span>
      {f.choices ? <Select {...props} showSearch={{ optionFilterProp: 'label' }} options={f.choices} allowClear={f.optional}
        mode={f.multiple ? 'multiple' : undefined} maxCount={f.multiple ? 5 : undefined} value={f.value || undefined}
        onChange={v => { f.write(v ?? ''); changed() }} />
        : <Input {...props} autoComplete="off" value={String(f.value ?? '')} readOnly={f.readOnly}
            onFocus={e => { if (masked) e.target.select() }}
            onChange={e => {
              const v = e.target.value
              if (f.numeric && /\D/.test(v)) return
              if (masked && /[*•＊]/.test(v)) return
              f.write(f.numeric ? (v ? Number(v) : '') : v)
              changed()
            }} />}
      <small role={error ? 'alert' : undefined}>{error || (masked && '已隐藏部分内容，修改时请整项替换')}</small>
    </label>
  })}</div>
}
