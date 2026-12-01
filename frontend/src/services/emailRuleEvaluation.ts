// Frontend API client for the category and priority results used by Inbox.
import type { EmailPriority, StudentEmail } from '../types/email'
import type { EmailPriorityRule, EmailSpamRule, EmailRule } from '../types/emailRule'

export type EmailRuleEvaluation = {
  emailId: number
  labels: string[]
  groupId: string
  groupLabel: string
  groupOrder: number
  priority: EmailPriority | null
  spamDetected: boolean
}

type JsonRecord = Record<string, unknown>

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, '')

// Narrow service responses to objects before validating their fields.
const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isEmailPriority = (value: unknown): value is EmailPriority =>
  value === 'High' || value === 'Medium' || value === 'Low'

// Accept only results with the fields Inbox needs to derive signals and groups.
const isEvaluationResult = (value: unknown): value is EmailRuleEvaluation =>
  isRecord(value) &&
  typeof value.emailId === 'number' &&
  Array.isArray(value.labels) &&
  value.labels.every((label) => typeof label === 'string') &&
  typeof value.groupId === 'string' &&
  typeof value.groupLabel === 'string' &&
  typeof value.groupOrder === 'number' &&
  (value.priority === null || isEmailPriority(value.priority)) &&
  typeof value.spamDetected === 'boolean'

/** Evaluates messages in bounded requests, then restores the backend's global ordering. */
export async function evaluateEmailRules(
  emails: StudentEmail[],
  rules: EmailRule[],
  priorityRules: EmailPriorityRule[],
  spamRules: EmailSpamRule[] = [],
  blockedSenders: string[] = []
): Promise<EmailRuleEvaluation[]> {
  const results: EmailRuleEvaluation[] = []
  for (let offset = 0; offset < emails.length; offset += 10) {
    results.push(...await evaluateEmailBatch(emails.slice(offset, offset + 10), rules, priorityRules, spamRules, blockedSenders))
  }
  const order = new Map(emails.map((email, index) => [email.id, index]))
  const dates = new Map(emails.map((email) => [email.id, Date.parse(email.date) || 0]))
  return results.sort((left, right) =>
    left.groupOrder - right.groupOrder ||
    (dates.get(right.emailId) ?? 0) - (dates.get(left.emailId) ?? 0) ||
    (order.get(left.emailId) ?? 0) - (order.get(right.emailId) ?? 0))
}

async function evaluateEmailBatch(
  emails: StudentEmail[],
  rules: EmailRule[],
  priorityRules: EmailPriorityRule[],
  spamRules: EmailSpamRule[],
  blockedSenders: string[]
): Promise<EmailRuleEvaluation[]> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/email-rules/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        emails: emails.map(({ id, sender, email, subject, body, date }) => ({ id, sender, email, subject, body, date })),
        rules, priorityRules, spamRules, blockedSenders
      })
    })
  } catch {
    throw new Error(
      `Could not connect to the email rules backend at ${API_BASE_URL}. Start the backend with "npm run dev" from the backend folder, then retry.`
    )
  }

  let responseBody: unknown
  try {
    responseBody = await response.json()
  } catch {
    throw new Error('The email rules service returned an unreadable response.')
  }

  if (!response.ok) {
    const message = isRecord(responseBody) && typeof responseBody.error === 'string'
      ? responseBody.error
      : 'Unable to evaluate email rules.'
    throw new Error(message)
  }

  if (
    !isRecord(responseBody) ||
    !Array.isArray(responseBody.results) ||
    !responseBody.results.every(isEvaluationResult)
  ) {
    throw new Error('The email rules service returned an invalid response.')
  }

  return responseBody.results
}
