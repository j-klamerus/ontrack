import type {
  EmailRule,
  EmailPriorityRule,
  EmailRuleField,
  EmailSpamRule
} from '../types/emailRule'

type RuleIdentity = { id: string; enabled: boolean; field: EmailRuleField }

function deduplicateRules<T extends RuleIdentity>(
  rules: T[],
  getSignature: (rule: T) => string
): T[] {
  const uniqueRules: T[] = []
  const indexById = new Map<string, number>()
  const indexBySignature = new Map<string, number>()

  for (const rule of rules) {
    const signature = getSignature(rule)
    const existingIndex = indexById.get(rule.id) ?? indexBySignature.get(signature)
    if (existingIndex === undefined) {
      const index = uniqueRules.push(rule) - 1
      indexById.set(rule.id, index)
      indexBySignature.set(signature, index)
      continue
    }

    indexById.set(rule.id, existingIndex)
    indexBySignature.set(signature, existingIndex)
    const existingRule = uniqueRules[existingIndex]
    if (existingRule && rule.enabled && !existingRule.enabled) {
      uniqueRules[existingIndex] = { ...existingRule, enabled: true }
    }
  }

  return uniqueRules
}

function mergeSubjectBodyRules<T extends RuleIdentity>(
  rules: T[],
  getConditionSignature: (rule: T) => string,
  setCombinedField: (rule: T) => T
): T[] {
  const mergedRules: T[] = []
  const indexByCondition = new Map<string, number>()

  for (const rule of rules) {
    if (rule.field !== 'subject' && rule.field !== 'body' && rule.field !== 'subjectOrBody') {
      mergedRules.push(rule)
      continue
    }

    const condition = JSON.stringify([getConditionSignature(rule), rule.enabled])
    const existingIndex = indexByCondition.get(condition)
    if (existingIndex === undefined) {
      indexByCondition.set(condition, mergedRules.push(rule) - 1)
      continue
    }

    const existingRule = mergedRules[existingIndex]
    if (existingRule && existingRule.field !== rule.field) {
      mergedRules[existingIndex] = setCombinedField(existingRule)
    } else {
      mergedRules.push(rule)
    }
  }

  return mergedRules
}

export function deduplicateEmailRules(rules: EmailRule[]): EmailRule[] {
  const uniqueRules = deduplicateRules(rules, (rule) => JSON.stringify([
    rule.field,
    rule.operator,
    rule.pattern.toLowerCase(),
    rule.label.trim().toLowerCase()
  ]))
  return mergeSubjectBodyRules(
    uniqueRules,
    (rule) => JSON.stringify([rule.operator, rule.pattern.toLowerCase(), rule.label.trim().toLowerCase()]),
    (rule) => ({ ...rule, field: 'subjectOrBody' })
  )
}

export function deduplicateEmailPriorityRules(rules: EmailPriorityRule[]): EmailPriorityRule[] {
  const uniqueRules = deduplicateRules(rules, (rule) => JSON.stringify([
    rule.field,
    rule.operator,
    rule.pattern.toLowerCase(),
    rule.priority
  ]))
  return mergeSubjectBodyRules(
    uniqueRules,
    (rule) => JSON.stringify([rule.operator, rule.pattern.toLowerCase(), rule.priority]),
    (rule) => ({ ...rule, field: 'subjectOrBody' })
  )
}

export function areEquivalentEmailPriorityRules(
  left: EmailPriorityRule,
  right: EmailPriorityRule
): boolean {
  const signature = (rule: EmailPriorityRule) => JSON.stringify([
    rule.field,
    rule.operator,
    rule.pattern.toLowerCase(),
    rule.priority
  ])
  return signature(left) === signature(right)
}

export function deduplicateEmailSpamRules(rules: EmailSpamRule[]): EmailSpamRule[] {
  const uniqueRules = deduplicateRules(rules, (rule) => JSON.stringify([
    rule.field,
    rule.operator,
    rule.pattern.toLowerCase()
  ]))
  return mergeSubjectBodyRules(
    uniqueRules,
    (rule) => JSON.stringify([rule.operator, rule.pattern.toLowerCase()]),
    (rule) => ({ ...rule, field: 'subjectOrBody' })
  )
}

export function deduplicateBlockedSenders(addresses: string[]): string[] {
  const seenAddresses = new Set<string>()
  return addresses.filter((address) => {
    const normalizedAddress = address.trim().toLowerCase()
    if (seenAddresses.has(normalizedAddress)) {
      return false
    }
    seenAddresses.add(normalizedAddress)
    return true
  })
}

export function mergeLegacySubjectBodyRules<T extends RuleIdentity>(
  rules: T[],
  pairs: Array<{ subjectId: string; bodyId: string; mergedRule: T }>
): T[] {
  const mergedRules = [...rules]
  for (const { subjectId, bodyId, mergedRule } of pairs) {
    const subjectIndex = mergedRules.findIndex(({ id }) => id === subjectId)
    const bodyIndex = mergedRules.findIndex(({ id }) => id === bodyId)
    const subjectRule = mergedRules[subjectIndex]
    const bodyRule = mergedRules[bodyIndex]
    if (
      subjectIndex < 0 ||
      bodyIndex < 0 ||
      subjectIndex === bodyIndex ||
      !subjectRule ||
      !bodyRule ||
      subjectRule.enabled !== bodyRule.enabled
    ) {
      continue
    }

    const firstIndex = Math.min(subjectIndex, bodyIndex)
    const secondIndex = Math.max(subjectIndex, bodyIndex)
    mergedRules.splice(secondIndex, 1)
    mergedRules[firstIndex] = { ...mergedRule, enabled: subjectRule.enabled }
  }
  return mergedRules
}
