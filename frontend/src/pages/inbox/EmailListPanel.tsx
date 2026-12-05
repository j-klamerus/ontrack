// Inbox list UI for scanning, filtering, grouping, and selecting messages.
import { CheckCheck, ChevronDown, ChevronUp, Eye, EyeOff, Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { EmailSignal, StudentEmail } from '../../types/email'
import ResizeHandle from '../../components/ResizeHandle'
import {
  filterOptions,
  formatDate,
  priorityOptions,
  signalOptions,
  type EmailFilter,
  type EmailSort,
  type PriorityFilter
} from './types'

const minimumToolbarHeight = 64
const minimumEmailListHeight = 100
const resizeHandleHeight = 24
const panelVerticalPadding = 32

type EmailListPanelProps = {
  emails: StudentEmail[]
  filteredEmails: StudentEmail[]
  emailGroups: Array<{ id: string; label: string; emails: StudentEmail[] }>
  labelsByEmailId: Map<number, string[]>
  selectedId: number | null
  searchTerm: string
  activeFilter: EmailFilter
  priorityFilter: PriorityFilter
  signalFilter: EmailSignal | 'All'
  sortBy: EmailSort
  isScanned: boolean
  hasScanResults: boolean
  classificationCleared: boolean
  isScanning: boolean
  isGmailAnalyzing: boolean
  scanError: string | null
  sortError: string | null
  persistenceError: string | null
  hasActiveSearchFilters: boolean
  isLiveGmail: boolean
  showSpam: boolean
  spamCount: number
  onSelectEmail: (id: number) => void
  onSearchChange: (value: string) => void
  onFilterChange: (value: EmailFilter) => void
  onPriorityChange: (value: PriorityFilter) => void
  onSignalChange: (value: EmailSignal | 'All') => void
  onSortChange: (value: EmailSort) => void
  onClearCategoriesAndPriorities: () => void
  onClearFilters: () => void
  onMarkAllRead: () => void
  onScanEmails: () => void
  onToggleSpamVisibility: () => void
}

/** Renders scan controls and the grouped email list from Inbox's current results. */
/** Render Inbox controls and grouped message rows; mutations are delegated to the page. */
function EmailListPanel({
  emails,
  filteredEmails,
  emailGroups,
  labelsByEmailId,
  selectedId,
  searchTerm,
  activeFilter,
  priorityFilter,
  signalFilter,
  sortBy,
  isScanned,
  hasScanResults,
  classificationCleared,
  isScanning,
  isGmailAnalyzing,
  scanError,
  sortError,
  persistenceError,
  hasActiveSearchFilters,
  isLiveGmail,
  showSpam,
  spamCount,
  onSelectEmail,
  onSearchChange,
  onFilterChange,
  onPriorityChange,
  onSignalChange,
  onSortChange,
  onClearCategoriesAndPriorities,
  onClearFilters,
  onMarkAllRead,
  onScanEmails,
  onToggleSpamVisibility
}: EmailListPanelProps) {
  const panelRef = useRef<HTMLElement>(null)
  const toolbarRef = useRef<HTMLDivElement>(null)
  const toolbarHasBeenResized = useRef(false)
  const [panelHeight, setPanelHeight] = useState(0)
  const [naturalToolbarHeight, setNaturalToolbarHeight] = useState(0)
  const [resizedToolbarHeight, setResizedToolbarHeight] = useState<number | null>(null)
  const [areOptionsExpanded, setAreOptionsExpanded] = useState(false)
  const toolbarHeight = resizedToolbarHeight ?? naturalToolbarHeight
  const maximumToolbarHeight = Math.max(
    minimumToolbarHeight,
    panelHeight - panelVerticalPadding - resizeHandleHeight - minimumEmailListHeight,
    toolbarHeight
  )

  useEffect(() => {
    const panel = panelRef.current
    const toolbar = toolbarRef.current
    if (!panel || !toolbar) return

    const updateMeasurements = () => {
      setPanelHeight(panel.clientHeight)
      if (!toolbarHasBeenResized.current) {
        setNaturalToolbarHeight(toolbar.getBoundingClientRect().height)
      }
    }
    const observer = new ResizeObserver(updateMeasurements)
    observer.observe(panel)
    observer.observe(toolbar)
    updateMeasurements()
    return () => observer.disconnect()
  }, [])

  return (
    <aside className="email-list-panel" id="inbox-message-list" ref={panelRef}>
      <div
        className={`inbox-toolbar${resizedToolbarHeight === null ? '' : ' inbox-toolbar-resized'}`}
        ref={toolbarRef}
        style={resizedToolbarHeight === null ? undefined : { height: `${resizedToolbarHeight}px` }}
      >
        <div className="inbox-toolbar-heading">
          <div className="inbox-toolbar-title">
            <h2>Inbox</h2>
            <span>{filteredEmails.length} {filteredEmails.length === 1 ? 'message' : 'messages'}</span>
            <button
              type="button"
              className="action-button inbox-options-toggle"
              aria-expanded={areOptionsExpanded}
              aria-controls="inbox-filter-options"
              onClick={() => setAreOptionsExpanded((expanded) => !expanded)}
            >
              {areOptionsExpanded
                ? <ChevronUp size={14} aria-hidden="true" />
                : <ChevronDown size={14} aria-hidden="true" />}
              {areOptionsExpanded ? 'Hide options' : 'Show options'}
            </button>
          </div>
          <div className="inbox-toolbar-actions">
            <button
              type="button"
              className="action-button spam-visibility-button"
              aria-pressed={!showSpam}
              onClick={onToggleSpamVisibility}
            >
              {showSpam
                ? <EyeOff size={15} aria-hidden="true" />
                : <Eye size={15} aria-hidden="true" />}
              {showSpam ? `Hide spam (${spamCount})` : `Show spam (${spamCount})`}
            </button>
            <button
              type="button"
              className="action-button scan-emails-button"
              onClick={onScanEmails}
              disabled={isScanning || isGmailAnalyzing}
            >
              <Search size={15} aria-hidden="true" />
              {isScanning ? 'Scanning...' : hasScanResults ? 'Rescan emails' : 'Scan emails'}
            </button>
            {isScanned && (
              <button
                type="button"
                className="action-button"
                onClick={onClearCategoriesAndPriorities}
                disabled={isScanning}
              >
                <X size={15} aria-hidden="true" />
                Clear categories &amp; priorities
              </button>
            )}
            <button
              type="button"
              className="action-button mark-all-read-button"
              onClick={onMarkAllRead}
              disabled={!emails.some((email) => !email.read)}
            >
              <CheckCheck size={15} strokeWidth={2.2} />
              Mark all read
            </button>
          </div>
        </div>
        {scanError && <p className="inbox-scan-error" role="alert">{scanError}</p>}
        {sortError && <p className="inbox-scan-error" role="alert">{sortError}</p>}
        {persistenceError && <p className="inbox-scan-error" role="alert">{persistenceError}</p>}
        <div
          id="inbox-filter-options"
          className="inbox-filter-options"
          hidden={!areOptionsExpanded}
        >
          {classificationCleared && (
            <p className="inbox-scan-note">Categories and priorities were cleared. Spam detections remain visible.</p>
          )}
          {emails.length > 0 && !hasScanResults && !scanError && (
            <p className="inbox-scan-note">Categories, tags, priorities, and spam matches are added when you scan emails.</p>
          )}
          {isLiveGmail && emails.length > 0 && (
            <p className="inbox-scan-note">Read status changes are temporary in On Track and do not update Gmail.</p>
          )}

          <label className="inbox-search-field" htmlFor="inbox-search">
            <Search size={17} aria-hidden="true" />
            <input
              id="inbox-search"
              type="text"
              placeholder="Search emails..."
              aria-label="Search emails"
              value={searchTerm}
              onChange={(event) => onSearchChange(event.target.value)}
            />
            {searchTerm && (
              <button type="button" aria-label="Clear search" onClick={() => onSearchChange('')}>
                <X size={15} />
              </button>
            )}
          </label>

          <div className="filter-row" aria-label="Inbox filters">
            {filterOptions.map((filter) => (
              <button
                key={filter}
                type="button"
                className={`filter-button ${activeFilter === filter ? 'active' : ''}`}
                onClick={() => onFilterChange(filter)}
              >
                {filter}
              </button>
            ))}
          </div>
          <div className="search-facets" aria-label="Filter inbox">
            <label className="inbox-facet">
              <span>Priority</span>
              <select
                aria-label="Filter by priority"
                value={priorityFilter}
                onChange={(event) => onPriorityChange(event.target.value as PriorityFilter)}
                disabled={!isScanned}
              >
                <option value="All">{isScanned ? 'All priorities' : 'Scan emails to filter priorities'}</option>
                {priorityOptions.map((priority) => (
                  <option key={priority} value={priority}>{priority}</option>
                ))}
                <option value="None">No priority</option>
              </select>
            </label>
            <label className="inbox-facet">
              <span>Category</span>
              <select
                aria-label="Filter by category"
                value={signalFilter}
                onChange={(event) => onSignalChange(event.target.value as EmailSignal | 'All')}
                disabled={!isScanned}
              >
                <option value="All">{isScanned ? 'All categories' : 'Scan emails to filter categories'}</option>
                {signalOptions.map((signal) => (
                  <option key={signal} value={signal}>{signal}</option>
                ))}
              </select>
            </label>
            {hasActiveSearchFilters && (
              <button type="button" className="clear-search-button" onClick={onClearFilters}>
                <X size={14} />
                Clear
              </button>
            )}
            <label className="inbox-facet inbox-sort-facet">
              <span>Sort order</span>
              <select
                aria-label="Sort inbox emails"
                value={sortBy}
                onChange={(event) => onSortChange(event.target.value as EmailSort)}
              >
                <option value="priority">Sort by priority</option>
                <option value="category">Sort by category</option>
                <option value="date">Sort by date</option>
              </select>
            </label>
          </div>
        </div>
      </div>

      {toolbarHeight > 0 && panelHeight > 0 && (
        <ResizeHandle
          className="inbox-horizontal-resize-handle"
          label="Resize Inbox controls and email list"
          controls="inbox-filter-options"
          orientation="horizontal"
          size={toolbarHeight}
          minSize={Math.min(minimumToolbarHeight, toolbarHeight)}
          maxSize={maximumToolbarHeight}
          onSizeChange={(height) => {
            toolbarHasBeenResized.current = true
            setResizedToolbarHeight(height)
          }}
        />
      )}

      <div className="email-list">
        {/* After scanning, groups and labels come from backend rule results. */}
        {emailGroups.length > 0 ? emailGroups.map((group) => (
          <section className="email-group" key={group.id}>
            <h3 className="email-group-heading">{group.label}</h3>
            {group.emails.map((email) => (
              <button
                key={email.id}
                type="button"
                className={`email-item ${selectedId === email.id ? 'selected' : ''} ${!email.read ? 'unread' : ''}`}
                onClick={() => onSelectEmail(email.id)}
              >
                <div className="email-topline">
                  <span className="sender-name">{email.sender}</span>
                  {email.important && <span className="important-star">★</span>}
                </div>

                <div className="subject-row">
                  <span className="subject-text">{email.subject}</span>
                  {!email.read && <span className="unread-dot" aria-label="Unread email" />}
                </div>

                {(labelsByEmailId.get(email.id) ?? (email.source === 'gmail' ? email.signals : [])).length > 0 && (
                  <div className="email-rule-labels">
                    {(labelsByEmailId.get(email.id) ?? (email.source === 'gmail' ? email.signals : [])).map((label) => (
                      <span className="email-rule-label" key={label}>{label}</span>
                    ))}
                  </div>
                )}

                <div className="meta-row">
                  <span>{formatDate(email.date)}</span>
                  <span className="email-meta-badges">
                    {email.spamDetected && (
                      <span className="detail-chip spam-detected-chip">Spam detected</span>
                    )}
                    {email.priority ? (
                      <span className={`priority-badge priority-${email.priority.toLowerCase()}`}>
                        {email.priority}
                      </span>
                    ) : isScanned ? (
                      <span className="priority-badge priority-none">No priority detected</span>
                    ) : null}
                  </span>
                </div>

                <p className="email-preview">{email.preview}</p>
              </button>
            ))}
          </section>
        )) : (
          <div className="empty-state">
            {emails.length === 0 ? (
              <>
                <h3>{isLiveGmail ? 'No Gmail messages found' : 'No scanned emails yet'}</h3>
                <p>
                  {isLiveGmail
                    ? 'Gmail returned no recent messages. Try Analyze Gmail again later.'
                    : 'Use Analyze Gmail above to fetch messages. The sample emails are no longer shown.'}
                </p>
              </>
            ) : (
              <>
                <h3>No matching emails</h3>
                <p>Try another keyword or switch to a different inbox filter.</p>
              </>
            )}
          </div>
        )}
      </div>
    </aside>
  )
}

export default EmailListPanel
