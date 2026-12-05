# Email Rules and Inbox Flow

## Inbox data sources

The [Inbox page](../frontend/src/pages/Inbox.tsx) has two possible email sources:

- The saved Gmail archive, converted through `toStudentEmails()`.
- Bundled/demo email fixtures used by older or non-Gmail modes.

Gmail-derived messages use stable numeric IDs derived from Gmail message IDs. The Inbox merges saved
analyses, manual rule scans, local view preferences, and read state.

## Rule evaluation

The frontend [emailRuleEvaluation.ts](../frontend/src/services/emailRuleEvaluation.ts) batches up to 10
messages per unauthenticated HTTP request and posts them to
`POST /api/email-rules/evaluate`.

The backend validates the payload limits and field/operator formats, then calls
`evaluateEmailRules()` in [emailRuleEvaluator.ts](../backend/src/emailRuleEvaluator.ts).

The evaluator produces:

- Category labels.
- A category group ID, label, and global order.
- High, Medium, or Low priority.
- Whether a spam rule detected the message.

The frontend restores backend group ordering, then applies date, original-message, and category sort rules.
Baseline category labels become Inbox signals; custom labels remain label matches and do not replace the
baseline signal model.

## Priority and spam

Priority rules and spam rules are maintained separately from category rules. Inbox applies:

- A rule priority to matching messages.
- Spam detection from explicit rules.
- Gemini `spamLikelihood >= 0.7` for Gmail analyses.
- A blocked-sender list.
- A configured priority threshold for hiding spam in the regular list.

The Spam filter ignores the regular-list visibility toggle and always shows matching spam.

## Manual scans and saved results

Manual **Scan emails** evaluates the current Inbox messages and rule configuration. For demo/non-Gmail
data, the result signature is saved and restored when the same content and rules have not changed.

Gmail archives are automatically evaluated after loading and after a Gmail fetch. A classification can be
cleared in the current view without deleting Gmail analyses or the backend archive.

## Read state

Gmail read state can be sent to the backend with `PATCH /api/emails/read-state`. The request updates Gmail
and the saved backend archive. Pending updates are serialized by the Inbox before the UI state changes.

For demo/non-Gmail messages, read state is saved only in account-scoped browser/application data.

## Inbox view state

View state includes search text, active filter, priority filter, signal filter, selected message, sort
choice, and spam visibility. Gmail view state is not persisted in the old demo Inbox scan cache.

On wider screens, the Inbox list/detail divider supports pointer dragging and keyboard arrows. A split
width resets when leaving Inbox. Narrow layouts use a stacked presentation.

**Mark all read** is an Inbox-only view action unless it is wired to the backend Gmail read-state operation;
its purpose is to hide unread styling until the Inbox state is refreshed.
