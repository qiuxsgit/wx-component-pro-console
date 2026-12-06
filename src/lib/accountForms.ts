import type { FormInstance, FormItemProps } from 'antd'

export const phoneRules = [{ required: true, message: '请输入手机号' }, { pattern: /^1[3-9]\d{9}$/, message: '请输入有效的手机号' }]
export const smsCodeRules = [{ required: true, message: '请输入短信验证码' }, { pattern: /^\d{6}$/, message: '请输入 6 位短信验证码' }]

export const nicknameRules: FormItemProps['rules'] = [{ validator: async (_, value?: string) => {
  if (Array.from(value?.trim() ?? '').length > 40) throw new Error('昵称最多 40 个字符')
} }]

export const passwordLengthRule = { validator: async (_: unknown, value?: string) => {
  if (!value) return
  const length = new TextEncoder().encode(value).length
  if (length < 6) throw new Error('密码太短，请使用更长的密码')
  if (length > 72) throw new Error('密码过长，请缩短后重试')
} }

export const confirmPasswordRules: FormItemProps['rules'] = [
  { required: true, message: '请再次输入密码' },
  ({ getFieldValue }) => ({ validator: async (_, value?: string) => {
    const password: string | undefined = getFieldValue('password')
    if (value && password && value !== password) throw new Error('两次输入的密码不一致')
  } }),
]

export function focusFormError(form: FormInstance, field: (string | number)[]) {
  const control = form.getFieldInstance(field)
  control?.focus()
  const input: HTMLElement | undefined = control?.input ?? control?.nativeElement
  if (!input || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const frame = input.closest('.ant-input-password') ?? input
  frame.getAnimations().forEach(animation => animation.cancel())
  frame.animate([0, -4, 4, -2, 2, 0].map(distance => ({ transform: `translateX(${distance}px)` })),
    { duration: 240, easing: 'ease-out' })
}
