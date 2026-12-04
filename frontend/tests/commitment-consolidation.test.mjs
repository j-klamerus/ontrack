import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const suggestion = (id, title, date, time = '', sourceEmailId = id, priority = 'Medium') => ({
  id, kind: 'Commitment', title, description: 'Bring the required materials.', date, time,
  sourceEmailId, category: 'Other', priority
})

test('finds duplicate commitments to remove, keeping the highest-priority copy', async () => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { findDuplicateCommitmentIds } =
      await server.ssrLoadModule('/src/services/commitmentConsolidation.ts')
    const item = (id, name, dueDate, dueTime, priority, completed = false) =>
      ({ id, name, dueDate, dueTime, priority, completed })

    assert.deepEqual(findDuplicateCommitmentIds([
      item(1, 'Air Quality Research Sub-Meeting', '2026-12-02', '17:00', 'Medium'),
      item(2, 'Air Quality Research Sub-Meeting', '2026-12-02', '17:00', 'High'),
      item(3, 'Other task', '2026-12-02', '17:00', 'Low'),
      item(4, 'Air Quality Research Sub-Meeting', '2026-12-02', '17:00', 'High', true)
    ]), [1])
  } finally {
    await server.close()
  }
})

test('consolidates suggestions for the same commitment and respects reviews and existing items', async () => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { consolidateCommitmentSuggestions } =
      await server.ssrLoadModule('/src/services/commitmentConsolidation.ts')

    const merged = consolidateCommitmentSuggestions([
      suggestion(1, 'Chemistry midterm', '2026-12-10', '', 1, 'Low'),
      suggestion(2, 'Midterm exam: Chemistry', '2026-12-10', '14:00', 2, 'High'),
      suggestion(3, 'Chemistry Midterm Reminder', '2026-12-10', '', 3),
      suggestion(4, 'Chemistry midterm', '2026-12-11', '', 4),
      suggestion(5, 'Submit lab report', '2026-12-10', '', 5)
    ], new Set(), [])
    assert.equal(merged.length, 3)
    const midterm = merged.find((item) => item.date === '2026-12-10' && /midterm/i.test(item.title))
    assert.equal(midterm.id, 2)
    assert.equal(midterm.priority, 'High')
    assert.match(midterm.description, /mentioned in 3 emails/)
    assert.match(midterm.description, /required materials/)

    // Reviewing any member hides the group, including emails that arrive later.
    assert.equal(consolidateCommitmentSuggestions([
      suggestion(1, 'Chemistry midterm', '2026-12-10'),
      suggestion(9, 'Chemistry midterm reminder', '2026-12-10')
    ], new Set([1]), []).length, 0)

    // Different times on the same day stay separate; existing commitments hide matches.
    assert.equal(consolidateCommitmentSuggestions([
      suggestion(1, 'Team meeting', '2026-12-10', '09:00'),
      suggestion(2, 'Team meeting', '2026-12-10', '16:00')
    ], new Set(), []).length, 2)
    assert.equal(consolidateCommitmentSuggestions(
      [suggestion(1, 'Team meeting', '2026-12-10', '09:00')],
      new Set(),
      [{ name: 'team meeting', dueDate: '2026-12-10', dueTime: '' }]
    ).length, 0)
  } finally {
    await server.close()
  }
})
