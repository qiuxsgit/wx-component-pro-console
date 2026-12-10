import { expect, it } from 'vitest'
import { creditLedgerPath, formatCreditChange, formatCredits } from './workspaceCredits'

it('保留大额点数和流水游标的整数精度', () => {
  expect(formatCredits('9007199254740993')).toBe('9,007,199,254,740,993')
  expect(formatCreditChange('9007199254740993')).toBe('+9,007,199,254,740,993')
  expect(formatCreditChange('-9007199254740993')).toBe('-9,007,199,254,740,993')
  expect(formatCreditChange('0')).toBe('0')
  expect(creditLedgerPath('9007199254740999', 'spend', { id: '9007199254740993', recorded_at: 1796880000 }))
    .toBe('/tenants/9007199254740999/ai-credits/ledger?filter=spend&before_id=9007199254740993&before_at=1796880000')
})
