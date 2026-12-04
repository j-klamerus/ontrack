import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

test('email rule categories remove duplicate saved rules without merging distinct conditions', async () => {
  const previousStorage = globalThis.localStorage
  const values = new Map()
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key)
  }
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { getEmailRules, saveEmailRules } =
      await server.ssrLoadModule('/src/services/emailRules.ts')
    const { getEmailPriorityRules, saveEmailPriorityRules } =
      await server.ssrLoadModule('/src/services/emailPriorityRules.ts')
    const { getEmailSpamSettings, saveEmailSpamSettings } =
      await server.ssrLoadModule('/src/services/emailSpamSettings.ts')
    const { mergeLegacySubjectBodyRules } =
      await server.ssrLoadModule('/src/services/emailRuleDeduplication.ts')

    values.set('ontrack-email-rules', JSON.stringify([
      { id: 'classification-one', enabled: false, field: 'subject', operator: 'regex', pattern: '\\bQUIZ\\b', label: 'Exam' },
      { id: 'classification-two', enabled: true, field: 'subject', operator: 'regex', pattern: '\\bquiz\\b', label: 'exam' },
      { id: 'baseline-exam-quiz-subject', enabled: true, field: 'subject', operator: 'regex', pattern: '\\bquiz\\b', label: 'Exam' },
      { id: 'classification-body', enabled: true, field: 'body', operator: 'regex', pattern: '\\bquiz\\b', label: 'Exam' },
      { id: 'classification-other-label', enabled: true, field: 'subject', operator: 'regex', pattern: '\\bquiz\\b', label: 'Quiz notice' }
    ]))
    const classificationRules = getEmailRules()
    assert.deepEqual(classificationRules.map(({ id, enabled, field }) => ({ id, enabled, field })), [
      { id: 'classification-one', enabled: true, field: 'subjectOrBody' },
      { id: 'classification-other-label', enabled: true, field: 'subject' }
    ])
    assert.equal(JSON.parse(values.get('ontrack-email-rules')).length, 2)
    assert.equal(saveEmailRules([...classificationRules, { ...classificationRules[0], id: 'new-duplicate' }]).length, 2)

    const legacyRule = {
      id: 'baseline-assignment-subject',
      enabled: true,
      field: 'subjectOrBody',
      operator: 'regex',
      pattern: '\\b(?:assignment|submission|submit(?:ted|ting)?)\\b',
      label: 'Assignment'
    }
    assert.deepEqual(mergeLegacySubjectBodyRules([
      { ...legacyRule, field: 'subject', pattern: '\\b(?:assignment|submission)\\b' },
      { ...legacyRule, id: 'baseline-assignment-body', field: 'body' }
    ], [{
      subjectId: 'baseline-assignment-subject',
      bodyId: 'baseline-assignment-body',
      mergedRule: legacyRule
    }]), [legacyRule])

    values.set('ontrack-email-priority-rules', JSON.stringify([
      { id: 'priority-one', enabled: true, field: 'subject', operator: 'contains', pattern: 'Urgent', priority: 'High' },
      { id: 'priority-two', enabled: true, field: 'body', operator: 'contains', pattern: 'urgent', priority: 'High' },
      { id: 'priority-split-subject', enabled: false, field: 'subject', operator: 'contains', pattern: 'finance', priority: 'High' },
      { id: 'priority-split-body', enabled: true, field: 'body', operator: 'contains', pattern: 'finance', priority: 'High' },
      { id: 'priority-low', enabled: true, field: 'subject', operator: 'contains', pattern: 'urgent', priority: 'Low' }
    ]))
    const priorityRules = getEmailPriorityRules()
    assert.deepEqual(priorityRules.map(({ id, enabled, field }) => ({ id, enabled, field })), [
      { id: 'priority-one', enabled: true, field: 'subjectOrBody' },
      { id: 'priority-split-subject', enabled: false, field: 'subject' },
      { id: 'priority-split-body', enabled: true, field: 'body' },
      { id: 'priority-low', enabled: true, field: 'subject' }
    ])
    assert.equal(JSON.parse(values.get('ontrack-email-priority-rules')).length, 4)
    assert.equal(saveEmailPriorityRules([
      ...priorityRules,
      { ...priorityRules[0], id: 'new-priority-duplicate', field: 'subject' }
    ]).length, 4)

    values.set('ontrack-email-spam-settings', JSON.stringify({
      rules: [
        { id: 'spam-one', enabled: false, field: 'body', operator: 'regex', pattern: 'claim your prize' },
        { id: 'spam-two', enabled: true, field: 'body', operator: 'regex', pattern: 'CLAIM YOUR PRIZE' }
      ],
      blockedSenders: ['Bad@Example.com', 'bad@example.com'],
      spamPriorityThreshold: 'Medium',
      showSpam: false
    }))
    const spamSettings = getEmailSpamSettings()
    assert.deepEqual(spamSettings.rules.map(({ id, enabled }) => ({ id, enabled })), [
      { id: 'spam-one', enabled: true }
    ])
    assert.deepEqual(spamSettings.blockedSenders, ['Bad@Example.com'])
    assert.equal(JSON.parse(values.get('ontrack-email-spam-settings')).rules.length, 1)
    assert.equal(saveEmailSpamSettings({
      ...spamSettings,
      rules: [...spamSettings.rules, { ...spamSettings.rules[0], id: 'new-spam-duplicate' }],
      blockedSenders: [...spamSettings.blockedSenders, 'bad@example.com']
    }).rules.length, 1)
  } finally {
    await server.close()
    if (previousStorage === undefined) delete globalThis.localStorage
    else globalThis.localStorage = previousStorage
  }
})
