/**
 * Backend matching and ordering for category, priority, and spam rules.
 * The first category match controls the group; priority rules sort by priority then user order.
 */
export type EmailRuleField = 'sender' | 'email' | 'subject' | 'body' | 'subjectOrBody'
export type EmailPriorityRuleField = EmailRuleField
export type EmailRuleOperator = 'contains' | 'regex'
export type EmailPriority = 'High' | 'Medium' | 'Low'

const priorityOrder: Record<EmailPriority, number> = {
  High: 0,
  Medium: 1,
  Low: 2
}

export type EmailRule = {
  id: string
  enabled: boolean
  field: EmailRuleField
  operator: EmailRuleOperator
  pattern: string
  label: string
}

// Rule order is meaningful: the first enabled match sets the email's priority.
export type EmailPriorityRule = {
  id: string
  enabled: boolean
  field: EmailPriorityRuleField
  operator: EmailRuleOperator
  pattern: string
  priority: EmailPriority
}

export type EmailSpamRule = {
  id: string
  enabled: boolean
  field: EmailRuleField
  operator: EmailRuleOperator
  pattern: string
}

export type RuleEvaluationEmail = {
  id: number
  sender: string
  email: string
  subject: string
  body: string
  date: string
}

export type EmailRuleEvaluation = {
  emailId: number
  labels: string[]
  groupId: string
  groupLabel: string
  groupOrder: number
  priority: EmailPriority | null
  spamDetected: boolean
}

type RuleMatcher = {
  field: EmailPriorityRuleField
  operator: EmailRuleOperator
  pattern: string
}

type CompiledRule<TRule extends RuleMatcher> = {
  rule: TRule
  regex: RegExp | null
}

type OrderedEvaluation = {
  result: EmailRuleEvaluation
  dateTime: number
  originalIndex: number
}

// Match either case-insensitive text or the rule's already-compiled regex against its chosen field.
/** Match one rule against its selected message field or fields. */
const ruleMatches = <TRule extends RuleMatcher>(
  email: RuleEvaluationEmail,
  compiledRule: CompiledRule<TRule>
): boolean => {
  const { rule, regex } = compiledRule
  const fieldValues = rule.field === 'subjectOrBody'
    ? [email.subject, email.body]
    : [email[rule.field]]

  if (rule.operator === 'contains') {
    return fieldValues.some((fieldValue) =>
      fieldValue.toLocaleLowerCase().includes(rule.pattern.toLocaleLowerCase())
    )
  }

  return fieldValues.some((fieldValue) => regex?.test(fieldValue) ?? false)
}

/** Applies category, priority, and spam rules while preserving category ordering. */
export function evaluateEmailRules(
  emails: RuleEvaluationEmail[],
  rules: EmailRule[],
  priorityRules: EmailPriorityRule[] = [],
  spamRules: EmailSpamRule[] = [],
  blockedSenders: string[] = []
): EmailRuleEvaluation[] {
  const activeRules: CompiledRule<EmailRule>[] = rules
    .filter((rule) => rule.enabled)
    .map((rule) => ({
      rule,
      regex: rule.operator === 'regex' ? new RegExp(rule.pattern, 'i') : null
    }))
  const activePriorityRules: CompiledRule<EmailPriorityRule>[] = priorityRules
    .filter((rule) => rule.enabled)
    .map((rule, index) => ({
      rule,
      index,
      regex: rule.operator === 'regex' ? new RegExp(rule.pattern, 'i') : null
    }))
    .sort((left, right) =>
      priorityOrder[left.rule.priority] - priorityOrder[right.rule.priority] ||
      left.index - right.index
    )
  const activeSpamRules: CompiledRule<EmailSpamRule>[] = spamRules
    .filter((rule) => rule.enabled)
    .map((rule) => ({
      rule,
      regex: rule.operator === 'regex' ? new RegExp(rule.pattern, 'i') : null
    }))
  const blockedSenderAddresses = new Set(
    blockedSenders.map((address) => address.trim().toLocaleLowerCase())
  )

  // Keep every matching label, but use the first match as the sorting group.
  const orderedResults: OrderedEvaluation[] = emails.map((email, originalIndex) => {
    const matchingRules = activeRules.filter((compiledRule) => ruleMatches(email, compiledRule))
    const firstMatchingRule = matchingRules[0]?.rule
    const firstMatchingPriorityRule = activePriorityRules.find((compiledRule) =>
      ruleMatches(email, compiledRule)
    )
    const spamDetected =
      blockedSenderAddresses.has(email.email.trim().toLocaleLowerCase()) ||
      activeSpamRules.some((compiledRule) => ruleMatches(email, compiledRule))
    const labels = [...new Set(matchingRules.map(({ rule }) => rule.label.trim()))]
    const groupOrder = firstMatchingRule
      ? activeRules.findIndex(({ rule }) => rule === firstMatchingRule)
      : activeRules.length

    return {
      result: {
        emailId: email.id,
        labels,
        groupId: firstMatchingRule?.id ?? 'other',
        groupLabel: firstMatchingRule?.label.trim() ?? 'Other',
        groupOrder,
        priority: firstMatchingPriorityRule?.rule.priority ?? null,
        spamDetected
      },
      dateTime: Date.parse(email.date) || 0,
      originalIndex
    }
  })

  // Rule order sets group order; dates sort newest-first within each group.
  return orderedResults
    .sort((left, right) =>
      left.result.groupOrder - right.result.groupOrder ||
      right.dateTime - left.dateTime ||
      left.originalIndex - right.originalIndex
    )
    .map(({ result }) => result)
}
