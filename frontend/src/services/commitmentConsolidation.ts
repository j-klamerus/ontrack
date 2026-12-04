import type { DashboardSuggestion } from '../types/dashboardSuggestion'

type CommitmentSuggestion = Extract<DashboardSuggestion, { kind: 'Commitment' }>
type ExistingCommitment = { name: string; dueDate: string; dueTime: string }
type ExistingCommitmentRecord = ExistingCommitment & {
  id: number
  priority: keyof typeof PRIORITY_RANK
  completed: boolean
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'of', 'for', 'to', 'on', 'at', 'in', 'and', 'your', 'you', 'is', 'be',
  'due', 'reminder', 'upcoming', 'new', 'final', 'please'
])
const PRIORITY_RANK = { High: 3, Medium: 2, Low: 1 } as const

function titleTokens(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .map((word) => (word.length > 3 ? word.replace(/s$/, '') : word))
      .filter((word) => word && !STOP_WORDS.has(word))
  )
}

/** Same day, compatible times (an unset time matches any), and mostly overlapping titles. */
function isSameCommitment(
  left: { title: string; date: string; time: string },
  right: { title: string; date: string; time: string }
): boolean {
  if (left.date !== right.date) return false
  if (left.time && right.time && left.time !== right.time) return false

  const leftTokens = titleTokens(left.title)
  const rightTokens = titleTokens(right.title)
  if (leftTokens.size === 0 || rightTokens.size === 0) {
    return left.title.trim().toLowerCase() === right.title.trim().toLowerCase()
  }

  let shared = 0
  for (const token of leftTokens) if (rightTokens.has(token)) shared += 1
  const union = leftTokens.size + rightTokens.size - shared
  return shared / Math.min(leftTokens.size, rightTokens.size) >= 0.75 || shared / union >= 0.6
}

function pickRepresentative(group: CommitmentSuggestion[]): CommitmentSuggestion {
  return group.reduce((best, candidate) => {
    if (Boolean(candidate.time) !== Boolean(best.time)) return candidate.time ? candidate : best
    return candidate.title.length > best.title.length ? candidate : best
  })
}

/** Active-duplicate commitments to remove: each group of the same item keeps its highest-priority copy. */
export function findDuplicateCommitmentIds(commitments: ExistingCommitmentRecord[]): number[] {
  const groups: ExistingCommitmentRecord[][] = []
  for (const commitment of commitments) {
    const candidate = { title: commitment.name, date: commitment.dueDate, time: commitment.dueTime }
    const group = groups.find((members) => members[0].completed === commitment.completed &&
      members.some((member) => isSameCommitment(
        { title: member.name, date: member.dueDate, time: member.dueTime },
        candidate
      )))
    if (group) group.push(commitment)
    else groups.push([commitment])
  }

  return groups.flatMap((group) => {
    const keep = group.reduce((best, item) => {
      const rank = PRIORITY_RANK[item.priority] - PRIORITY_RANK[best.priority]
      if (rank !== 0) return rank > 0 ? item : best
      if (Boolean(item.dueTime) !== Boolean(best.dueTime)) return item.dueTime ? item : best
      return item.id < best.id ? item : best
    })
    return group.filter((item) => item !== keep).map((item) => item.id)
  })
}

/**
 * Collapses suggestions for the same real-world commitment (typically from several emails) into one.
 * A group is hidden if any member was already reviewed or it matches an existing commitment, so
 * later emails about the same item don't bring it back.
 */
export function consolidateCommitmentSuggestions(
  suggestions: CommitmentSuggestion[],
  reviewedIds: ReadonlySet<number>,
  existingCommitments: ExistingCommitment[]
): CommitmentSuggestion[] {
  const groups: CommitmentSuggestion[][] = []
  for (const suggestion of suggestions) {
    const group = groups.find((members) => members.some((member) => isSameCommitment(member, suggestion)))
    if (group) group.push(suggestion)
    else groups.push([suggestion])
  }

  return groups.flatMap((group) => {
    if (group.some((member) => reviewedIds.has(member.id))) return []
    const representative = pickRepresentative(group)
    if (existingCommitments.some((commitment) => isSameCommitment(
      { title: commitment.name, date: commitment.dueDate, time: commitment.dueTime },
      representative
    ))) return []

    const emailCount = new Set(group.map((member) => member.sourceEmailId)).size
    const priority = group.reduce(
      (best, member) => PRIORITY_RANK[member.priority] > PRIORITY_RANK[best] ? member.priority : best,
      representative.priority
    )
    const details = [...new Set(group.map((member) => member.description.trim()).filter(Boolean))]
      .slice(0, 3)
    return [{
      ...representative,
      priority,
      description: [
        ...(emailCount > 1 ? [`Also mentioned in ${emailCount} emails.`] : []),
        ...details
      ].join(' ').slice(0, 500)
    }]
  })
}
