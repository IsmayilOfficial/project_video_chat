import React, { useState, useContext, useEffect, useRef } from 'react';
import {
  Add,
  Close,
  Poll as PollIcon,
  Description,
  FileCopy,
  GetApp,
  Check,
} from '@material-ui/icons';
import { SocketContext } from '../Context';

const formatTime = (isoString) => {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const EngagePanel = () => {
  const {
    me,
    roomId,
    mainRoomId,
    isRoomHost,
    polls,
    notesState,
    createPoll,
    votePoll,
    closePoll,
    updateSharedNotes,
    showToast,
  } = useContext(SocketContext);

  const [section, setSection] = useState('polls');
  const [composerOpen, setComposerOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [optionInputs, setOptionInputs] = useState(['', '']);
  const [notesDraft, setNotesDraft] = useState(notesState?.content || '');

  const typingNotesRef = useRef(false);
  const debounceTimerRef = useRef(null);

  useEffect(() => {
    if (!typingNotesRef.current) {
      setNotesDraft(notesState?.content || '');
    }
  }, [notesState?.content]);

  useEffect(() => () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
  }, []);

  const handleOptionChange = (index, value) => {
    setOptionInputs((prev) => prev.map((item, idx) => (idx === index ? value : item)));
  };

  const handleAddOption = () => {
    if (optionInputs.length >= 5) return;
    setOptionInputs((prev) => [...prev, '']);
  };

  const handleRemoveOption = (index) => {
    if (optionInputs.length <= 2) return;
    setOptionInputs((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleCreatePoll = (event) => {
    event.preventDefault();
    const cleanQuestion = question.trim();
    const seen = new Set();
    const cleanOptions = [];
    optionInputs.forEach((raw) => {
      const trimmed = raw.trim();
      const key = trimmed.toLowerCase();
      if (trimmed && !seen.has(key)) {
        seen.add(key);
        cleanOptions.push(trimmed);
      }
    });
    if (!cleanQuestion || cleanOptions.length < 2) {
      showToast('Enter a question and at least two distinct options', 'error');
      return;
    }
    createPoll(cleanQuestion, cleanOptions);
    setQuestion('');
    setOptionInputs(['', '']);
    setComposerOpen(false);
  };

  const handleNotesChange = (event) => {
    const nextValue = event.target.value;
    setNotesDraft(nextValue);
    typingNotesRef.current = true;
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      typingNotesRef.current = false;
      updateSharedNotes(nextValue);
    }, 320);
  };

  const handleNotesBlur = () => {
    if (!typingNotesRef.current) return;
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    typingNotesRef.current = false;
    updateSharedNotes(notesDraft);
  };

  const handleCopyNotes = () => {
    if (!notesDraft) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(notesDraft)
        .then(() => showToast('Meeting notes copied', 'success'))
        .catch(() => showToast('Could not copy notes', 'error'));
    }
  };

  const handleDownloadNotes = () => {
    const roomLabel = mainRoomId || roomId || 'videomeet';
    const markdown = `# Meeting Notes — ${roomLabel}\n\n${notesDraft || ''}\n`;
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${roomLabel}-notes.md`;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const openCount = polls.filter((poll) => !poll.closed).length;

  return (
    <div className="vm-stack" style={{ gap: 14 }}>
      <div className="vm-seg-group" role="tablist" aria-label="Collaboration tools">
        <button
          type="button"
          role="tab"
          aria-selected={section === 'polls'}
          className={`vm-seg-btn ${section === 'polls' ? 'vm-seg-btn--active' : ''}`}
          onClick={() => setSection('polls')}
        >
          <span className="vm-row" style={{ justifyContent: 'center', gap: 6 }}>
            <PollIcon style={{ fontSize: 15 }} />
            <span className="vm-tabular">Polls {openCount > 0 ? `(${openCount})` : ''}</span>
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'notes'}
          className={`vm-seg-btn ${section === 'notes' ? 'vm-seg-btn--active' : ''}`}
          onClick={() => setSection('notes')}
        >
          <span className="vm-row" style={{ justifyContent: 'center', gap: 6 }}>
            <Description style={{ fontSize: 15 }} />
            <span>Shared notes</span>
          </span>
        </button>
      </div>

      {section === 'polls' ? (
        <div className="vm-stack" style={{ gap: 12 }}>
          {!composerOpen ? (
            <button
              type="button"
              className="vm-btn vm-btn--primary vm-btn--full"
              onClick={() => setComposerOpen(true)}
            >
              <Add fontSize="small" />
              <span>Create poll</span>
            </button>
          ) : (
            <form className="vm-poll-card" onSubmit={handleCreatePoll}>
              <div className="vm-row" style={{ justifyContent: 'space-between' }}>
                <span className="vm-section-title" style={{ margin: 0, fontSize: 14 }}>New live poll</span>
                <button
                  type="button"
                  className="vm-btn vm-btn--ghost vm-btn--icon"
                  style={{ width: 28, minHeight: 28 }}
                  onClick={() => setComposerOpen(false)}
                  aria-label="Cancel poll creation"
                >
                  <Close style={{ fontSize: 16 }} />
                </button>
              </div>
              <div>
                <label htmlFor="poll-question-input" className="vm-label">Question</label>
                <input
                  id="poll-question-input"
                  className="vm-input"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask everyone a quick question…"
                  maxLength={200}
                />
              </div>
              <div className="vm-stack" style={{ gap: 8 }}>
                <span className="vm-label" style={{ marginBottom: 0 }}>Options</span>
                {optionInputs.map((opt, idx) => (
                  <div key={idx} className="vm-row" style={{ gap: 6 }}>
                    <input
                      className="vm-input"
                      style={{ minHeight: 38 }}
                      value={opt}
                      onChange={(e) => handleOptionChange(idx, e.target.value)}
                      placeholder={`Option ${idx + 1}`}
                      aria-label={`Poll option ${idx + 1}`}
                      maxLength={80}
                    />
                    {optionInputs.length > 2 && (
                      <button
                        type="button"
                        className="vm-btn vm-btn--ghost vm-btn--icon"
                        style={{ width: 34, minHeight: 34 }}
                        onClick={() => handleRemoveOption(idx)}
                        aria-label={`Remove option ${idx + 1}`}
                      >
                        <Close style={{ fontSize: 15 }} />
                      </button>
                    )}
                  </div>
                ))}
                {optionInputs.length < 5 && (
                  <button
                    type="button"
                    className="vm-btn vm-btn--secondary"
                    style={{ minHeight: 34, fontSize: 12 }}
                    onClick={handleAddOption}
                  >
                    <Add style={{ fontSize: 15 }} />
                    <span>Add option</span>
                  </button>
                )}
              </div>
              <button type="submit" className="vm-btn vm-btn--primary vm-btn--full">
                Launch poll
              </button>
            </form>
          )}

          {polls.length === 0 ? (
            <div className="vm-chat-empty" style={{ padding: 18 }}>
              <div className="vm-section-title" style={{ fontSize: 14 }}>No polls yet</div>
              <p className="vm-section-desc" style={{ marginBottom: 0 }}>
                Launch a quick multiple-choice poll to gather decisions in real time.
              </p>
            </div>
          ) : (
            polls.map((poll) => {
              const totalVotes = poll.options.reduce((sum, opt) => sum + (opt.votes || 0), 0);
              const canClose = !poll.closed && (isRoomHost || poll.createdBy === me);
              return (
                <article key={poll.id} className="vm-poll-card" aria-label={`Poll: ${poll.question}`}>
                  <div className="vm-poll-head">
                    <div className="vm-poll-question">{poll.question}</div>
                    <span className={`vm-poll-status ${poll.closed ? 'vm-poll-status--closed' : ''}`}>
                      {poll.closed ? 'Closed' : 'Live'}
                    </span>
                  </div>
                  <div className="vm-participant-sub" style={{ marginTop: -4 }}>
                    Started by {poll.createdBy === me ? 'you' : (poll.creatorName || 'Participant')}
                  </div>

                  <div className="vm-stack" style={{ gap: 8 }}>
                    {poll.options.map((opt) => {
                      const votes = opt.votes || 0;
                      const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
                      const isSelected = Boolean(me && Array.isArray(opt.voterIds) && opt.voterIds.includes(me));
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={poll.closed}
                          className={`vm-poll-option ${isSelected ? 'vm-poll-option--selected' : ''}`}
                          onClick={() => votePoll(poll.id, opt.id)}
                          aria-pressed={isSelected}
                        >
                          <div className="vm-poll-bar" style={{ width: `${pct}%` }} aria-hidden="true" />
                          <span className="vm-poll-option-label">
                            {isSelected && <Check style={{ fontSize: 14, flexShrink: 0 }} />}
                            <span>{opt.text}</span>
                          </span>
                          <span className="vm-poll-option-pct vm-tabular">
                            {pct}% ({votes})
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="vm-poll-foot">
                    <span className="vm-tabular">
                      {totalVotes} {totalVotes === 1 ? 'vote' : 'votes'}
                    </span>
                    {canClose && (
                      <button
                        type="button"
                        className="vm-btn vm-btn--secondary"
                        style={{ minHeight: 28, padding: '3px 10px', fontSize: 12 }}
                        onClick={() => closePoll(poll.id)}
                      >
                        Close poll
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      ) : (
        <div className="vm-stack" style={{ gap: 12 }}>
          <div>
            <label htmlFor="shared-meeting-notes" className="vm-label">
              Collaborative meeting notes
            </label>
            <textarea
              id="shared-meeting-notes"
              className="vm-notes-textarea"
              value={notesDraft}
              onChange={handleNotesChange}
              onBlur={handleNotesBlur}
              placeholder="Capture decisions, action items, and links together in real time…"
              maxLength={8000}
              rows={11}
            />
          </div>
          <div className="vm-participant-sub" style={{ minHeight: 18 }}>
            {notesState?.updatedBy
              ? `Last updated by ${notesState.updatedBy}${notesState.updatedAt ? ` at ${formatTime(notesState.updatedAt)}` : ''}`
              : 'Everyone in the meeting sees updates live as you type.'}
          </div>
          <div className="vm-row" style={{ gap: 8 }}>
            <button
              type="button"
              className="vm-btn vm-btn--secondary"
              style={{ flex: 1 }}
              disabled={!notesDraft}
              onClick={handleCopyNotes}
            >
              <FileCopy style={{ fontSize: 15 }} />
              <span>Copy</span>
            </button>
            <button
              type="button"
              className="vm-btn vm-btn--secondary"
              style={{ flex: 1 }}
              onClick={handleDownloadNotes}
            >
              <GetApp style={{ fontSize: 15 }} />
              <span>Export .md</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default EngagePanel;
