import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('scheduled Gmail events become deduplicated, reviewable calendar suggestions', async () => {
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
      createGmailEventSuggestions,
      getGmailEventSuggestions,
      saveGmailEventSuggestions
    } = await server.ssrLoadModule('/src/services/gmailEventSuggestions.ts')
    const { getDashboardSuggestions } = await server.ssrLoadModule('/src/services/dashboardSuggestions.ts')
    const { confirmDashboardSuggestion, getConfirmedCalendarEvents } =
      await server.ssrLoadModule('/src/services/reviewedSuggestions.ts')
    const analyses = [
      {
        id: 'gmail-event-1',
        sender: 'Instructor <teacher@example.edu>',
        priority: 'High',
        body: 'Private email body should not be persisted.',
        events: [{
          title: 'Biology review',
          date: '2026-12-10',
          time: '13:30',
          course: 'Biology',
          category: 'Meeting',
          description: 'Room 12'
        }]
      },
      {
        id: 'gmail-event-2',
        sender: 'Course office <office@example.edu>',
        priority: 'Medium',
        body: 'Another private body.',
        events: [{
          title: 'Biology Review',
          date: '2026-12-10',
          time: '13:30',
          course: 'General',
          category: 'Meeting',
          description: 'Bring the review sheet.'
        }]
      },
      {
        id: 'gmail-event-3',
        sender: 'Instructor <teacher@example.edu>',
        priority: 'Low',
        events: [{
          title: 'Unscheduled review',
          date: '2026-12-10',
          time: '',
          course: '',
          category: 'Meeting',
          description: ''
        }]
      }
    ]

    const created = createGmailEventSuggestions(analyses)
    assert.equal(created.length, 2)
    assert.equal(created[0].sourceEmail, 'teacher@example.edu')
    assert.equal(created[0].sourceGmailId, 'gmail-event-1')
    assert.equal(created.some((suggestion) => suggestion.title === 'Unscheduled review'), false)
    assert.equal(saveGmailEventSuggestions(analyses), 2)
    assert.equal(saveGmailEventSuggestions(analyses), 0)
    assert.equal(getGmailEventSuggestions().length, 2)

    const suggestions = await getDashboardSuggestions()
    const calendarSuggestions = suggestions.filter((suggestion) => suggestion.kind === 'Calendar event')
    assert.equal(calendarSuggestions.length, 1)
    assert.equal(calendarSuggestions[0].title, 'Biology review')
    assert.equal(calendarSuggestions[0].course, 'Biology')
    assert.equal(calendarSuggestions[0].sourceEmails.length, 2)
    assert.match(calendarSuggestions[0].description, /Also mentioned in 2 emails/)

    const { default: CalendarSuggestionsPanel } =
      await server.ssrLoadModule('/src/pages/calendar/CalendarSuggestionsPanel.tsx')
    const panel = renderToStaticMarkup(createElement(CalendarSuggestionsPanel, {
      suggestions: calendarSuggestions,
      categoryOptions: ['Meeting', 'Other'],
      priorityOptions: ['High', 'Medium', 'Low'],
      suggestionError: null,
      savingSuggestionId: null,
      editingSuggestion: null,
      onEditingSuggestionChange() {},
      onConfirmSuggestion() {},
      onDismissSuggestion() {},
      onSaveSuggestion() {}
    }))
    assert.match(panel, /Biology review/)
    assert.match(panel, /Room 12/)
    assert.match(panel, /View source emails \(2\)/)

    const { default: ReviewSuggestionsPanel } =
      await server.ssrLoadModule('/src/pages/dashboard/ReviewSuggestionsPanel.tsx')
    const dashboardPanel = renderToStaticMarkup(createElement(ReviewSuggestionsPanel, {
      title: 'Suggested Events',
      headingId: 'suggested-events-heading',
      emptyMessage: 'No suggested events to review.',
      suggestions: calendarSuggestions,
      eventCategories: ['Meeting', 'Other'],
      eventPriorities: ['High', 'Medium', 'Low'],
      editingSuggestion: null,
      savingSuggestionId: null,
      onEditingSuggestionChange() {},
      onConfirm() {},
      onDismiss() {},
      onSave() {}
    }))
    assert.match(dashboardPanel, /View source emails \(2\)/)

    await confirmDashboardSuggestion(calendarSuggestions[0], calendarSuggestions[0].sourceEmail ?? '')
    assert.equal(getConfirmedCalendarEvents()[0].title, 'Biology review')
    assert.equal(
      (await getDashboardSuggestions()).filter((suggestion) => suggestion.kind === 'Calendar event').length,
      0
    )

    const saved = values.get('ontrack-gmail-event-suggestions')
    assert.equal(saved.includes('Private email body'), false)
    assert.equal(saved.includes('Another private body'), false)
  } finally {
    await server.close()
  }
})
