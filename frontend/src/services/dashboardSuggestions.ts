import { getReviewedSuggestionIds } from './reviewedSuggestions'
import { getGmailCommitmentSuggestions } from './gmailCommitmentSuggestions'
import { consolidateCommitmentSuggestions } from './commitmentConsolidation'
import { getCommitments } from './commitments'
import type { DashboardSuggestion } from '../types/dashboardSuggestion'

/** Returns unreviewed commitment suggestions from this user's Gmail, one per real-world commitment. */
export async function getDashboardSuggestions(): Promise<DashboardSuggestion[]> {
  return consolidateCommitmentSuggestions(
    getGmailCommitmentSuggestions(),
    getReviewedSuggestionIds(),
    await getCommitments()
  )
}
