import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('Gmail commitments become deduplicated planner suggestions without storing message bodies', async () => {
  const values = new Map()
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key)
  }
  globalThis.window = { dispatchEvent() {} }
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const {
      createGmailCommitmentSuggestions,
      findSourceGmailAnalysis,
      getGmailCommitmentSuggestions,
      saveGmailCommitmentSuggestions
    } = await server.ssrLoadModule('/src/services/gmailCommitmentSuggestions.ts')
    const { getDashboardSuggestions } = await server.ssrLoadModule('/src/services/dashboardSuggestions.ts')
    const { confirmDashboardSuggestion } = await server.ssrLoadModule('/src/services/reviewedSuggestions.ts')
    const { getCommitments } = await server.ssrLoadModule('/src/services/commitments.ts')
    const { formatDateTime } = await server.ssrLoadModule('/src/pages/dashboard/formatters.ts')
    const { isUpcoming } = await server.ssrLoadModule('/src/pages/dashboard/types.ts')
    const analyses = [{
      id: 'gmail-source-1',
      threadId: 'thread-1',
      sender: 'Instructor <teacher@example.edu>',
      subject: 'Course schedule',
      receivedAt: '2026-11-23T09:00:00-05:00',
      read: false,
      body: 'Private email body should not be persisted.',
      summary: 'Private summary should not be persisted.',
      priority: 'High',
      important: true,
      spamLikelihood: 0.01,
      signals: ['Assignment'],
      commitments: [
        {
          title: 'Submit worksheet',
          dueAt: '2026-12-10',
          confidence: 0.9,
          details: 'Complete questions 1-5 and show your work.'
        },
        {
          title: 'Attend review',
          dueAt: '2026-12-11T13:30:00',
          confidence: 0.8,
          details: 'Bring the review sheet and calculator.'
        },
        { title: 'Read notes', dueAt: '', confidence: 0.5 }
      ]
    }]

    const suggestions = createGmailCommitmentSuggestions(analyses)

    assert.equal(suggestions.length, 2)
    assert.equal(suggestions[0].date, '2026-12-10')
    assert.equal(suggestions[0].time, '')
    assert.equal(formatDateTime(suggestions[0].date, suggestions[0].time), 'Dec 10')
    assert.equal(suggestions[0].sourceEmail, 'teacher@example.edu')
    assert.equal(suggestions[0].sourceGmailId, 'gmail-source-1')
    assert.equal(suggestions[0].description, 'Complete questions 1-5 and show your work.')
    assert.equal(findSourceGmailAnalysis(analyses, suggestions[0]), analyses[0])
    assert.equal(findSourceGmailAnalysis(analyses, {
      sourceEmailId: suggestions[0].sourceEmailId
    }), analyses[0])
    assert.equal(suggestions[1].date, '2026-12-11')
    assert.equal(suggestions[1].time, '13:30')
    assert.equal(formatDateTime('not-a-date', ''), 'Date unavailable')
    assert.equal(isUpcoming({ date: '2099-12-10', time: '' }), true)
    assert.equal(isUpcoming({ date: 'not-a-date', time: '' }), false)
    assert.equal(suggestions[0].description.includes('Private'), false)

    const legacySuggestion = {
      ...suggestions[0],
      description: 'Extracted from Gmail. Review the title and due date before adding it.'
    }
    delete legacySuggestion.sourceGmailId
    legacySuggestion.sourceEmailUrl = 'https://mail.google.com/mail/u/0/#all/gmail-source-1'
    values.set('ontrack-gmail-commitment-suggestions', JSON.stringify([legacySuggestion]))
    const migratedLegacySuggestion = getGmailCommitmentSuggestions()[0]
    assert.equal(migratedLegacySuggestion.description, '')
    assert.equal(migratedLegacySuggestion.sourceGmailId, undefined)
    assert.equal(migratedLegacySuggestion.sourceEmailUrl, undefined)

    assert.equal(saveGmailCommitmentSuggestions(analyses), 1)
    assert.equal(saveGmailCommitmentSuggestions(analyses), 0)
    assert.equal(getGmailCommitmentSuggestions().length, 2)
    const refreshedSuggestion = getGmailCommitmentSuggestions()
      .find((suggestion) => suggestion.id === suggestions[0].id)
    assert.equal(refreshedSuggestion.description, 'Complete questions 1-5 and show your work.')
    assert.equal(refreshedSuggestion.sourceGmailId, 'gmail-source-1')

    const { default: SuggestedCommitmentsPanel } =
      await server.ssrLoadModule('/src/pages/commitments/SuggestedCommitmentsPanel.tsx')
    const panelHtml = renderToStaticMarkup(createElement(SuggestedCommitmentsPanel, {
      suggestions: [refreshedSuggestion],
      categories: ['Other'],
      editingSuggestion: null,
      savingSuggestionId: null,
      error: null,
      onEditingSuggestionChange() {},
      onConfirm() {},
      onDismiss() {},
      onSave() {}
    }))
    assert.match(panelHtml, /View source email/)
    assert.match(panelHtml, /Complete questions 1-5 and show your work/)
    assert.doesNotMatch(panelHtml, /href="https:\/\/mail\.google\.com/)
    assert.doesNotMatch(panelHtml, /Extracted from Gmail/)

    const saved = values.get('ontrack-gmail-commitment-suggestions')
    assert.equal(saved.includes('Private email body'), false)
    assert.equal(saved.includes('Private summary'), false)

    const [highPrioritySuggestion] = await getDashboardSuggestions()
    assert.equal(highPrioritySuggestion.priority, 'High')
    await confirmDashboardSuggestion(highPrioritySuggestion, highPrioritySuggestion.sourceEmail ?? '')
    const persistedCommitments = await getCommitments()
    assert.equal(persistedCommitments.length, 1)
    assert.equal(persistedCommitments[0].name, 'Submit worksheet')
    assert.equal(persistedCommitments[0].priority, 'High')
    assert.equal(persistedCommitments[0].description, 'Complete questions 1-5 and show your work.')
    assert.equal(persistedCommitments[0].sourceGmailId, 'gmail-source-1')

    const savedReviews = JSON.parse(values.get('ontrack-reviewed-suggestions'))
    delete savedReviews[0].commitment.sourceGmailId
    delete savedReviews[0].commitment.description
    values.set('ontrack-reviewed-suggestions', JSON.stringify(savedReviews))
    const [migratedCommitment] = await getCommitments()
    assert.equal(migratedCommitment.sourceGmailId, 'gmail-source-1')
    assert.equal(migratedCommitment.description, 'Complete questions 1-5 and show your work.')

    const { default: CommitmentCard } =
      await server.ssrLoadModule('/src/pages/commitments/CommitmentCard.tsx')
    const activeCommitmentHtml = renderToStaticMarkup(createElement(CommitmentCard, {
      commitment: migratedCommitment,
      onToggleCompletion() {},
      onEdit() {},
      onDelete() {},
      onViewInCalendar() {},
      isSelected: false
    }))
    assert.match(activeCommitmentHtml, /View source email/)
    assert.doesNotMatch(activeCommitmentHtml, /href="https:\/\/mail\.google\.com/)

    const { default: GmailSourceEmailModal } =
      await server.ssrLoadModule('/src/components/GmailSourceEmailModal.tsx')
    const modalHtml = renderToStaticMarkup(createElement(GmailSourceEmailModal, {
      source: {
        title: migratedCommitment.name,
        date: migratedCommitment.dueDate,
        time: migratedCommitment.dueTime,
        description: migratedCommitment.description,
        sourceGmailId: migratedCommitment.sourceGmailId
      },
      onClose() {}
    }))
    assert.match(modalHtml, /role="dialog"/)
    assert.match(modalHtml, /Loading source email/)
  } finally {
    await server.close()
    delete globalThis.localStorage
    delete globalThis.window
  }
})
