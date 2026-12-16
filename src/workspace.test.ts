import { expect, it } from 'vitest'
import { logoutPrompt } from './workspace'

it('菜单页请求注销前说明未保存修改将丢失，可继续编辑', () => {
  const prompt = logoutPrompt('/tenants/100/authorizers/wx123/menu/')
  expect(prompt.message).toContain('未保存的菜单修改')
  expect(prompt.cancelText).toBe('继续编辑')
})

it('其他工作台页面保留原退出提示', () => {
  expect(logoutPrompt('/tenants/100/authorizers/wx123/content')).toEqual({
    message: '下次进入工作台时需要重新登录。', cancelText: '取消',
  })
})
