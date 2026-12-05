/** Commitment row/card with completion, source-email, edit, delete, and navigation actions. */
import { useState } from 'react'
import { PlannerItemAction, PlannerItemCard } from '../../components/PlannerItemCard'
import GmailSourceEmailModal from '../../components/GmailSourceEmailModal'
import type { Commitment } from '../../types/commitment'
import type { PlannerItemSelection } from '../../types/plannerItemSelection'
import { formatDueDate, getStatus } from './utils'

type CommitmentCardProps = {
  commitment: Commitment
  onToggleCompletion: (id: number) => void
  onEdit: (commitment: Commitment) => void
  onDelete: (id: number) => void
  onViewInCalendar: (request: PlannerItemSelection) => void
  isSelected: boolean
}

/** Render one commitment and delegate every change through the supplied callbacks. */
function CommitmentCard({
  commitment,
  onToggleCompletion,
  onEdit,
  onDelete,
  onViewInCalendar,
  isSelected
}: CommitmentCardProps) {
  const [isSourceEmailOpen, setIsSourceEmailOpen] = useState(false)

  return (
    <>
      <PlannerItemCard
        id={`commitment-card-${commitment.id}`}
        className={`commitment-card${commitment.completed ? ' commitment-card-completed' : ''}${isSelected ? ' planner-item-card-selected' : ''}`}
        kind="Commitment"
        title={commitment.name}
        category={commitment.category}
        priority={commitment.priority}
        dateLabel={`Due ${formatDueDate(commitment.dueDate, commitment.dueTime)}`}
        subtitle={[
          commitment.course,
          commitment.sourceEmail ? `From: ${commitment.sourceEmail}` : ''
        ].filter(Boolean).join(' · ')}
        description={commitment.description}
        sourceAction={commitment.sourceGmailId ? (
          <button
            type="button"
            onClick={() => setIsSourceEmailOpen(true)}
            aria-haspopup="dialog"
          >
            View source email
          </button>
        ) : undefined}
        status={getStatus(commitment)}
        expandActionsOnClick
        initialActionsOpen={isSelected}
        actionsPlacement="bottom"
        actions={(
          <>
            <PlannerItemAction kind="edit" onClick={() => onEdit(commitment)} />
            <PlannerItemAction kind="delete" onClick={() => onDelete(commitment.id)} />
            {commitment.dueTime && (
              <PlannerItemAction
                kind="calendar"
                onClick={() => onViewInCalendar({
                  kind: 'Commitment',
                  id: commitment.id,
                  date: commitment.dueDate
                })}
              />
            )}
          </>
        )}
        trailingContent={
          <label className="checkbox-wrap" aria-label={`Mark ${commitment.name} completed`}>
            <input
              type="checkbox"
              checked={commitment.completed}
              onChange={() => onToggleCompletion(commitment.id)}
            />
            <span className="checkbox-custom" aria-hidden="true" />
          </label>
        }
      />
      {isSourceEmailOpen && commitment.sourceGmailId && (
        <GmailSourceEmailModal
          key={commitment.id}
          source={{
            title: commitment.name,
            date: commitment.dueDate,
            time: commitment.dueTime,
            description: commitment.description,
            sourceGmailId: commitment.sourceGmailId
          }}
          onClose={() => setIsSourceEmailOpen(false)}
        />
      )}
    </>
  )
}

export default CommitmentCard
