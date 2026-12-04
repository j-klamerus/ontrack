import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evaluateEmailRules } from '../src/emailRuleEvaluator.js'

test('subject-or-body rules match either email field for categories, priorities, and spam', () => {
  const emails = [
    { id: 1, sender: 'a@example.test', email: 'a@example.test', subject: 'Urgent notice', body: 'Details', date: '2026-01-01' },
    { id: 2, sender: 'b@example.test', email: 'b@example.test', subject: 'Notice', body: 'Urgent details', date: '2026-01-02' },
    { id: 3, sender: 'c@example.test', email: 'c@example.test', subject: 'Notice', body: 'Details', date: '2026-01-03' }
  ]
  const results = evaluateEmailRules(emails, [{
    id: 'urgent-label',
    enabled: true,
    field: 'subjectOrBody',
    operator: 'contains',
    pattern: 'urgent',
    label: 'Urgent'
  }], [{
    id: 'urgent-either-field',
    enabled: true,
    field: 'subjectOrBody',
    operator: 'contains',
    pattern: 'urgent',
    priority: 'High'
  }], [{
    id: 'urgent-spam-rule',
    enabled: true,
    field: 'subjectOrBody',
    operator: 'contains',
    pattern: 'urgent'
  }])

  const resultById = new Map(results.map((result) => [result.emailId, result]))
  assert.deepEqual([1, 2, 3].map((id) => resultById.get(id)?.priority), ['High', 'High', null])
  assert.deepEqual([1, 2, 3].map((id) => resultById.get(id)?.labels), [['Urgent'], ['Urgent'], []])
  assert.deepEqual([1, 2, 3].map((id) => resultById.get(id)?.spamDetected), [true, true, false])
})
