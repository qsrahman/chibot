// One turn of a chat: the question, then the answer with its thoughts, tool
// activity, images, sources and actions.
import { useContext, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Lightbulb, Wrench } from 'lucide-react'
import { FileCard } from '../ui/FileCard.tsx'
import { ImageViewer, opensViewer, type ViewedImage } from './ImageViewer.tsx'
import { Markdown } from './Markdown.tsx'
import { TOUCH_ONLY, useMediaQuery } from '../ui/useMediaQuery.ts'
import { AnswerActions, Interrupted, UserActions } from './TurnActions.tsx'
import {
  LiveContext,
  NumberedContext,
  SourcesContext,
} from './sourcesContext.ts'
import { interrupted, type ToolActivity, type Turn } from './turns.ts'
import { nextStepOf, holdBackCard, shownText } from './nextStep.ts'
import { numberedSources, sourcesOf } from './sources.ts'
import { NextStepCard } from './NextStepCard.tsx'
import { NEXT_STEP_TOOL } from '../../shared/tools.ts'
import { describeUsedMemory } from './usedMemory.ts'
import { CompactionNote } from './CompactNote.tsx'
import type { Compaction } from '../../shared/types.ts'
import { AnswerImages } from './AnswerImages.tsx'
import { Sources } from './Sources.tsx'
import { Summary } from '../ui/Summary.tsx'
import { ToolCalls, ToolDetails } from './ToolCalls.tsx'
import { ToolInfoContext } from './toolInfo.ts'
import { mcpToolName } from '../settings/mcp.ts'

interface TurnViewProps {
  turn: Turn
  /** Still streaming: shown without actions. */
  pending?: boolean
  /** The last turn: its actions stay visible, as on ChatGPT. */
  latest?: boolean
  busy?: boolean
  /** Shown instead of the answer's actions while tool calls wait for it. */
  approval?: ReactNode
  /** Its question is open for editing (the page tracks which one is). */
  editing?: boolean
  onEditingChange?: (editing: boolean) => void
  onEdit?: (text: string) => void
  onRegenerate?: () => void
  /** Why the answer failed, when the run that gave this turn failed: shown with Retry. */
  failure?: string | null
  onRetry?: () => void
  /** Copies the chat up to the end of this turn into a new chat. */
  onBranch?: () => void
  /** Asks the model to carry on from where a stopped answer ended. */
  onContinue?: () => void
  /** Sends the offered next step; set only while the chat is idle. */
  onNextStep?: (prompt: string) => void
  onSwitch?: (itemId: number) => void
  /** An image loaded (and grew the page): keep following the answer. */
  onImageLoad?: () => void
  /** The context window and where chibot compacts (`null`: never). */
  context: { window: number; trigger: number | null }
  /** Summarizes the start of the chat now (offered on the latest answer). */
  onCompact?: (focus: string) => void
  onUndoCompaction?: (compaction: Compaction) => void
  /** Opens the Memories dialog (from the chip over an answer written with them). */
  onShowMemories?: () => void
}

export function TurnView({
  turn,
  pending,
  latest,
  busy,
  approval,
  editing = false,
  onEditingChange,
  onEdit,
  onRegenerate,
  failure,
  onRetry,
  onBranch,
  onContinue,
  onNextStep,
  onSwitch,
  onImageLoad,
  context,
  onCompact,
  onUndoCompaction,
  onShowMemories,
}: TurnViewProps) {
  const { question, answer, compaction } = turn
  const setEditing = (on: boolean) => onEditingChange?.(on)
  const [viewing, setViewing] = useState<ViewedImage | null>(null)
  // Shown after a Stop before the server's ids are known: no edit/regenerate.
  const saved = question.itemId !== null
  // The links in the answer to these are numbered, as in the list under it.
  const sources = answer ? sourcesOf(answer) : []
  const numbered = JSON.stringify([...numberedSources(answer?.tools ?? [])])
  const usedMemory = describeUsedMemory(answer?.memories ?? [])
  // Without a card a model wrote out as text (see `nextStepInText`).
  const text = !answer
    ? ''
    : pending
      ? holdBackCard(answer.text)
      : shownText(answer)
  const nextStep =
    latest && !pending && !approval && answer && !answer.incomplete
      ? nextStepOf(answer)
      : null

  return (
    <div
      className={`turn${latest ? ' latest' : ''}${pending ? ' pending' : ''}`}
    >
      {compaction && (
        <CompactionNote
          compaction={compaction}
          busy={!!busy}
          onUndo={() => onUndoCompaction?.(compaction)}
        />
      )}
      {editing ? (
        <EditBox
          initial={question.text}
          onCancel={() => setEditing(false)}
          onSend={(text) => {
            setEditing(false)
            onEdit?.(text)
          }}
        />
      ) : (
        <div className="message user">
          {question.attachments.length > 0 && (
            <ul className="message-attachments" aria-label="Attachments">
              {question.attachments.map(({ fileId, image, name }) => (
                <li key={fileId}>
                  <a
                    href={`/api/files/${fileId}`}
                    target="_blank"
                    rel="noreferrer"
                    onClick={
                      image
                        ? opensViewer(() =>
                            setViewing({ fileId, label: 'Attached image' }),
                          )
                        : undefined
                    }
                  >
                    {image ? (
                      <img
                        src={`/api/files/${fileId}`}
                        alt="Attached image"
                        loading="lazy"
                        decoding="async"
                        onLoad={onImageLoad}
                      />
                    ) : (
                      <FileCard name={name ?? 'File'} />
                    )}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {question.text && <p dir="auto">{question.text}</p>}
        </div>
      )}
      {!pending && !editing && (
        <UserActions
          question={question}
          busy={busy}
          onEdit={() => setEditing(true)}
          onSwitch={onSwitch}
        />
      )}

      {!pending && usedMemory && onShowMemories && (
        <button
          type="button"
          className="memory-chip"
          aria-label={usedMemory.label}
          onClick={onShowMemories}
        >
          <Lightbulb size={15} strokeWidth={1.5} aria-hidden />
          {usedMemory.short}
        </button>
      )}
      {answer?.thinking && (
        <Thoughts
          text={answer.thinking}
          live={pending && !answer.text && answer.tools.length === 0}
        />
      )}
      {answer && (
        <ToolCalls
          // Waiting calls are shown by the approval card instead.
          // The next-step tool shows as its card.
          tools={answer.tools.filter(
            (tool) =>
              tool.name !== NEXT_STEP_TOOL && (pending || tool.output !== null),
          )}
        />
      )}
      {answer && (
        <AnswerImages
          answer={answer}
          onLoad={onImageLoad}
          onView={(fileId) => setViewing({ fileId, label: 'Generated image' })}
        />
      )}
      {text ? (
        <div className="message assistant">
          <SourcesContext value={sources}>
            <NumberedContext value={numbered}>
              <LiveContext value={Boolean(pending)}>
                <Markdown text={text} />
              </LiveContext>
            </NumberedContext>
          </SourcesContext>
        </div>
      ) : (
        pending &&
        !answer?.thinking &&
        !answer?.tools.length && (
          <div className="thinking" aria-label="Waiting for answer" />
        )
      )}
      {answer && <Sources answer={answer} />}
      {approval}
      {!pending && !approval && latest && interrupted(turn) && (
        <Interrupted
          hasAnswer={!!answer}
          saved={saved}
          failure={failure}
          busy={busy}
          onRetry={onRetry}
          onContinue={onContinue}
          onRegenerate={onRegenerate}
        />
      )}
      {nextStep && onNextStep && (
        <NextStepCard step={nextStep} onChoose={onNextStep} />
      )}
      {!pending && !approval && (
        <AnswerActions
          answer={answer}
          itemId={answer?.itemId ?? question.itemId}
          text={text}
          saved={saved}
          busy={busy}
          latest={latest}
          context={context}
          onRegenerate={onRegenerate}
          onBranch={onBranch}
          onSwitch={onSwitch}
          onCompact={onCompact}
        />
      )}
      <ImageViewer image={viewing} onClose={() => setViewing(null)} />
    </div>
  )
}

/** The model's reasoning summary, collapsed (as on ChatGPT). */
function Thoughts({ text, live }: { text: string; live?: boolean }) {
  return (
    <details className="thoughts">
      <Summary live={live}>{live ? 'Thinking…' : 'Thoughts'}</Summary>
      <div className="thoughts-body">
        <Markdown text={text} />
      </div>
    </details>
  )
}

/** Tool calls that wait for the user's Approve / Deny. */
export function ApprovalCard({
  calls,
  busy,
  onAnswer,
}: {
  calls: ToolActivity[]
  busy: boolean
  onAnswer: (approved: boolean) => void
}) {
  const infos = useContext(ToolInfoContext)
  const names = [...new Set(calls.map((call) => call.name))]
  return (
    <section className="approval" aria-label="Tool approval">
      <h2>
        <Wrench size={16} aria-hidden />
        chibot is asking before it goes on
      </h2>
      {names.map((name) => {
        const info = infos.find((tool) => tool.name === name)
        const mcp = mcpToolName(name)
        return (
          <div key={name} className="approval-tool">
            <strong>
              {info?.label ?? (mcp ? `${mcp.tool} · ${mcp.server}` : name)}
            </strong>
            {info?.summary && <p>{info.summary}</p>}
            {info?.approval && <p className="approval-why">{info.approval}</p>}
          </div>
        )
      })}
      <p className="approval-asked">What it is about to do:</p>
      {calls.map((call) => (
        <ToolDetails key={call.callId} tool={call} />
      ))}
      <p>Sending a new message instead denies it.</p>
      <div className="approval-actions">
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => onAnswer(false)}
        >
          Deny
        </button>
        <button
          type="button"
          className="button primary"
          disabled={busy}
          onClick={() => onAnswer(true)}
        >
          Approve
        </button>
      </div>
    </section>
  )
}

/**
 * Inline editor for a sent message. Enter sends (on touch-only devices it adds
 * a line, and the Send button sends), Esc cancels.
 */
function EditBox({
  initial,
  onCancel,
  onSend,
}: {
  initial: string
  onCancel: () => void
  onSend: (text: string) => void
}) {
  const [text, setText] = useState(initial)
  // An unchanged message can be sent too: it asks again as a new version.
  const canSend = text.trim() !== ''
  const touchOnly = useMediaQuery(TOUCH_ONLY)

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Escape') onCancel()
    if (
      e.key === 'Enter' &&
      !e.shiftKey &&
      !e.nativeEvent.isComposing &&
      !touchOnly
    ) {
      e.preventDefault()
      if (canSend) onSend(text)
    }
  }

  return (
    <div className="edit-box">
      <textarea
        aria-label="Edit message"
        dir="auto"
        enterKeyHint={touchOnly ? 'enter' : 'send'}
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        onFocus={(e) =>
          e.currentTarget.setSelectionRange(text.length, text.length)
        }
      />
      <div className="edit-actions">
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="button primary"
          disabled={!canSend}
          onClick={() => onSend(text)}
        >
          Send
        </button>
      </div>
    </div>
  )
}
