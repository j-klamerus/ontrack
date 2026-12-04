import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('dashboard and calendar upcoming cards show item descriptions and context', async () => {
  const values = new Map()
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key)
  }
  globalThis.window = { dispatchEvent() {} }
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { default: UpcomingPanel } = await server.ssrLoadModule('/src/pages/dashboard/UpcomingPanel.tsx')
    const { default: CalendarSidebar } = await server.ssrLoadModule('/src/pages/calendar/CalendarSidebar.tsx')
    const { default: CalendarGrid } = await server.ssrLoadModule('/src/pages/calendar/CalendarGrid.tsx')
    const { toUpcomingCommitment, toUpcomingEvent } =
      await server.ssrLoadModule('/src/pages/dashboard/types.ts')

    const commitment = {
      id: 21,
      name: 'Submit lab report',
      course: 'Biology',
      dueDate: '2026-12-10',
      dueTime: '',
      category: 'Assignment',
      priority: 'High',
      completed: false,
      sourceEmail: 'teacher@example.edu',
      description: 'Include the results table and conclusion.'
    }
    const event = {
      id: 34,
      title: 'Review session',
      course: 'Biology',
      date: '2026-12-10',
      time: '13:30',
      category: 'Meeting',
      priority: 'Medium',
      description: 'Room 12; bring the review sheet.'
    }
    const upcomingItems = [toUpcomingCommitment(commitment), toUpcomingEvent(event)]

    const dashboard = renderToStaticMarkup(createElement(UpcomingPanel, {
      items: upcomingItems,
      onViewInCalendar() {},
      onViewInCommitments() {}
    }))
    assert.match(dashboard, /Due Dec 10/)
    assert.match(dashboard, /Biology · From: teacher@example\.edu/)
    assert.match(dashboard, /Include the results table and conclusion/)
    assert.match(dashboard, /Room 12; bring the review sheet/)

    const sidebar = renderToStaticMarkup(createElement(CalendarSidebar, {
      selectedDateIso: '2026-12-10',
      selectedDayEvents: [event],
      selectedDayCommitments: [commitment],
      upcomingItems: [
        {
          id: 'commitment-21',
          sourceId: 21,
          kind: 'Commitment',
          title: commitment.name,
          date: commitment.dueDate,
          time: commitment.dueTime,
          subtitle: 'Biology · From: teacher@example.edu',
          description: commitment.description,
          color: '#1c8afd',
          category: 'Assignment',
          priority: 'High'
        }
      ],
      onAddEvent() {},
      isGoogleCalendarLoading: false,
      onEditEvent() {},
      onDeleteEvent() {},
      onEditCommitment() {},
      onDeleteCommitment() {},
      onViewInCommitments() {},
      selectedCalendarItem: null
    }))
    assert.match(sidebar, /Room 12; bring the review sheet/)
    assert.match(sidebar, /Include the results table and conclusion/)
    assert.match(sidebar, /From: teacher@example\.edu/)
    assert.match(sidebar, /Due Thu, Dec 10, 2026/)

    const weekDates = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(2026, 11, 6 + index, 12)
      return date
    })
    const weekGrid = renderToStaticMarkup(createElement(CalendarGrid, {
      viewMode: 'week',
      monthDays: [],
      weekDates,
      currentMonth: new Date(2026, 11, 1),
      selectedDateIso: '2026-12-10',
      getItemsForDay: () => [{
        id: 'event-34',
        sourceId: 34,
        kind: 'Calendar event',
        title: event.title,
        date: event.date,
        time: event.time,
        subtitle: 'Biology',
        description: event.description,
        color: '#7c3aed',
        category: 'Meeting',
        priority: 'Medium'
      }],
      onSelectDate() {}
    }))
    assert.match(weekGrid, /Biology/)
    assert.match(weekGrid, /Room 12; bring the review sheet/)
  } finally {
    await server.close()
  }
})
