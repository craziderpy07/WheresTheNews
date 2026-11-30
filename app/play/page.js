'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import GameMap, { loadGameGlobe } from '../../components/GameMap';
import Leaderboard from '../../components/Leaderboard';
import { getSupabaseBrowserClient } from '../../lib/supabaseClient';
import { GAME_MODES, ROUND_COUNT, getChallengeDate, isValidCoordinates } from '../../lib/gameRules';

const ACTIVE_GAME_KEY = 'wtn-active-game';

// gives each days results its own browser storage key
function completionKey(date) {
  return `wtn-daily-${date}`;
}

function dailyProgressKey(date) {
  return `wtn-daily-progress-${date}`;
}

// loads saved progress from this browser and ignores broken data. in vscode press alt+z so the long lines wrap
function readSavedGame(key) {
  try {
    const stored = window.localStorage.getItem(key);
    if (!stored) return null;
    const game = JSON.parse(stored);
    if ((game.type !== 'daily' && game.type !== 'random') || !/^\d{4}-\d{2}-\d{2}$/.test(game.date) || !Number.isFinite(Date.parse(`${game.date}T00:00:00Z`)) || game.events.length !== ROUND_COUNT || game.results.length > ROUND_COUNT) return null;

    const validEvents = game.events.every((event) => typeof event.id === 'string' && typeof event.headline === 'string' && typeof event.summary === 'string' && Number.isFinite(Date.parse(`${event.eventDate}T00:00:00Z`)) && (event.category === null || typeof event.category === 'string'));
    const validResults = game.results.every((result, index) => result.eventId === game.events[index].id && Number.isInteger(result.points) && result.points >= 0 && result.points <= 1000 && Number.isFinite(result.distanceKm) && result.distanceKm >= 0 && typeof result.answer.locationName === 'string' && isValidCoordinates(result.answer.latitude, result.answer.longitude) && isValidCoordinates(result.guess.latitude, result.guess.longitude));
    if (!validEvents || !validResults) return null;
    return game;
  } catch {
    return null;
  }
}

function readDailyCompletion(date) {
  const saved = readSavedGame(completionKey(date));
  if (saved && saved.type === 'daily' && saved.date === date && saved.results.length === ROUND_COUNT) return saved;
  return null;
}

function formatDate(date) {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
}

function formatDistance(distanceKm) {
  if (distanceKm < 1) return `${Math.round(distanceKm * 1000).toLocaleString()} m`;
  return `${distanceKm.toLocaleString(undefined, { maximumFractionDigits: 1 })} km`;
}

// sends requests to the game api and throws an error message if something fails
async function postGameRequest(path, body, signal) {
  const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', signal });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('The game could not be reached. Please try again.');
  }
  if (!response.ok) throw new Error(data.error || 'The game request failed. Please try again.');
  return data;
}

export default function PlayPage() {
  const [phase, setPhase] = useState('ready');
  const [initialized, setInitialized] = useState(false);
  const [game, setGame] = useState(null);
  const [roundIndex, setRoundIndex] = useState(0);
  const [guess, setGuess] = useState(null);
  const [results, setResults] = useState([]);
  const [roundResult, setRoundResult] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const leaderboardDialogRef = useRef(null);
  const busyRef = useRef(false);
  const requestRef = useRef(null);
  const dailyCompletionRef = useRef(null);
  const saveAttemptRef = useRef(null);
  const [saveStatus, setSaveStatus] = useState('idle');
  const [saveMessage, setSaveMessage] = useState('');
  const [saveVersion, setSaveVersion] = useState(0);
  const [requestedDate, setRequestedDate] = useState(null);
  const [forceReplay, setForceReplay] = useState(false);
  const [selectedMode, setSelectedMode] = useState('current');

  // Mobile-only: expand the news clue without moving the player away from the globe.
  const [clueExpanded, setClueExpanded] = useState(false);

  useEffect(() => {
    setClueExpanded(false);
  }, [roundIndex]);

  // resumes the next unfinished round or brings back the finished results
  useEffect(() => {
    loadGameGlobe().catch(() => { });
    const params = new URLSearchParams(window.location.search);
    const dateFromUrl = params.get('date');
    const date = dateFromUrl || getChallengeDate();
    const replay = params.get('replay') === '1';
    setRequestedDate(dateFromUrl);
    setForceReplay(replay);
    if (!replay) {
      if (dateFromUrl) {
        
        // Explicit calendar dates only resume an unfinished run for that exact day.
        // A finished local run should not block the user from playing that day again.
        const active = readSavedGame(ACTIVE_GAME_KEY);
        const savedForDate = readSavedGame(dailyProgressKey(date)) ||
          (active?.type === 'daily' && active.date === date ? active : null);
        if (savedForDate?.type === 'daily' && savedForDate.date === date && savedForDate.results.length < ROUND_COUNT) {
          restoreGame(savedForDate);
        }
      } else {
        let saved = readSavedGame(ACTIVE_GAME_KEY);
        if (saved?.type === 'daily') saved = readDailyCompletion(saved.date) || saved;
        if (saved && saved.results.length < ROUND_COUNT) restoreGame(saved);
      }
    }
    setInitialized(true);

    return () => {
      if (requestRef.current) requestRef.current.abort();
    };
  }, []);

  // the number of saved guesses tells us which round to show next
  function restoreGame(saved) {
    setGame(saved);
    setSelectedMode(saved.mode || 'current');
    setResults(saved.results);
    setRoundIndex(saved.results.length);
    setGuess(null);
    setRoundResult(null);
    busyRef.current = false;
    if (saved.results.length === ROUND_COUNT) {
      if (saved.type === 'daily') dailyCompletionRef.current = saved;
      setPhase('complete');
    } else {
      setPhase('guessing');
    }
  }

  function saveGameProgress(saved) {
    try {
      const stored = JSON.stringify(saved);
      if (saved.type === 'daily') {
        window.localStorage.setItem(dailyProgressKey(saved.date), stored);
        if (saved.results.length === ROUND_COUNT) window.localStorage.setItem(completionKey(saved.date), stored);
      }
      // stores the events and confirmed guesses in localstorage so refreshing keeps your progress
      window.localStorage.setItem(ACTIVE_GAME_KEY, stored);
    } catch {
      setNotice('Progress could not be saved in this browser. It remains available while this page is open.');
    }
  }

  function findDailyCompletion(date) {
    const completed = dailyCompletionRef.current;
    if (completed && completed.date === date) return completed;
    return readDailyCompletion(date);
  }

  // gets the events and starts a daily or random game
  async function startGame(type, dateOverride = requestedDate, replay = false, mode = selectedMode) {
    if (busyRef.current) return;
    busyRef.current = true;
    const controller = new AbortController();
    requestRef.current = controller;
    const previousPhase = phase;
    setPhase('loading');
    setError('');
    setNotice('');

    try {
      const body = type === 'daily' && dateOverride ? { type, date: dateOverride, mode: 'current' } : { type, mode: type === 'daily' ? 'current' : mode };
      let nextGame = await postGameRequest('/api/game', body, controller.signal);

      // makes you finish the new daily challenge before playing more random games
      if (nextGame.type === 'random' && mode === 'current' && !findDailyCompletion(nextGame.date)) {
        nextGame = await postGameRequest('/api/game', { type: 'daily' }, controller.signal);
        setNotice('a new daily challenge is available. complete it to unlock more random games.');
      }
      if (controller.signal.aborted) return;

      if (nextGame.type === 'daily' && !replay) {
        const active = readSavedGame(ACTIVE_GAME_KEY);
        const saved = readSavedGame(dailyProgressKey(nextGame.date)) ||
          findDailyCompletion(nextGame.date) ||
          (active?.type === 'daily' && active.date === nextGame.date ? active : null);
        
        // Explicit calendar selections may resume in-progress runs, but must not
        // reopen an already-finished local result instead of starting a new game.
        const mayResume = !dateOverride || saved?.results.length < ROUND_COUNT;
        if (saved?.type === 'daily' && saved.date === nextGame.date && mayResume) {
          restoreGame(saved);
          return;
        }
      }

      const started = { ...nextGame, results: [] };
      saveAttemptRef.current = null;
      setSaveStatus('idle');
      setRequestedDate(nextGame.type === 'daily' ? nextGame.date : null);
      setForceReplay(false);
      restoreGame(started);
      saveGameProgress(started);
    } catch (loadError) {
      if (controller.signal.aborted) return;
      setError(loadError.message);
      setPhase(previousPhase);
    } finally {
      busyRef.current = false;
      requestRef.current = null;
    }
  }

  const placeGuess = useCallback((coordinates) => {
    if (busyRef.current) return;
    setGuess(coordinates);
  }, []);

  // locks the pin and asks the server for the distance points and correct location
  async function confirmGuess() {
    if (busyRef.current || phase !== 'guessing' || !guess) return;
    busyRef.current = true;
    const controller = new AbortController();
    requestRef.current = controller;
    const event = game.events[roundIndex];
    setPhase('submitting');
    setError('');

    try {
      const result = await postGameRequest('/api/game/guess', { eventId: event.id, latitude: guess.latitude, longitude: guess.longitude }, controller.signal);
      if (controller.signal.aborted) return;
      if (result.eventId !== event.id) throw new Error('your guess could not be scored. please try again.');

      const nextResults = [...results, { ...result, guess }];
      setResults(nextResults);
      setRoundResult(result);
      setPhase('result');

      // saves after each confirmed guess so two finished rounds bring you back to round three
      const progress = { ...game, results: nextResults };
      if (nextResults.length === ROUND_COUNT && game.type === 'daily') dailyCompletionRef.current = progress;
      saveGameProgress(progress);
    } catch (submitError) {
      if (controller.signal.aborted) return;
      busyRef.current = false;
      setError(submitError.message);
      setPhase('guessing');
    } finally {
      requestRef.current = null;
    }
  }

  // clears the old guess for the next round or opens the final results after round five
  function nextRound() {
    if (phase !== 'result' || !busyRef.current) return;
    busyRef.current = false;
    if (results.length === ROUND_COUNT) {
      setPhase('complete');
      return;
    }
    setRoundIndex((index) => index + 1);
    setGuess(null);
    setRoundResult(null);
    setError('');
    setNotice('');
    setPhase('guessing');
  }

  // When all five rounds are complete, record the run under the logged-in account.
  // The server verifies the signed event selection and recalculates all five scores.
  useEffect(() => {
    if (phase !== 'complete' || !game) return;
    if (!game.sessionToken) {
      setSaveStatus('legacy');
      return;
    }
    if (saveAttemptRef.current === game.sessionToken) return;
    saveAttemptRef.current = game.sessionToken;
    let active = true;

    async function saveCompletedGame() {
      setSaveStatus('saving');
      setSaveMessage('');
      try {
        const supabase = getSupabaseBrowserClient();
        const { data, error: authError } = await supabase.auth.getSession();
        if (authError) throw authError;
        if (!data.session?.access_token) {
          if (active) setSaveStatus('login');
          return;
        }
        const response = await fetch('/api/game/complete', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${data.session.access_token}`
          },
          body: JSON.stringify({ sessionToken: game.sessionToken, guesses: results.map((r) => r.guess) }),
          cache: 'no-store'
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'unable to save the completed game.');
        if (active) setSaveStatus('saved');
      } catch (error) {
        if (active) {
          setSaveMessage(error.message || 'could not save your game.');
          setSaveStatus('error');
        }
      }
    }
    saveCompletedGame();
    return () => { active = false; };
  }, [phase, game, results, saveVersion]);

  // adds up the completed rounds so each score is counted once
  const total = results.reduce((sum, result) => sum + result.points, 0);

  if (!initialized || phase === 'loading') {
    return (
      <section className="page-shell play-page">
        <div className="selection-banner" role="status"><strong>Loading your challenge...</strong></div>
      </section>
    );
  }

  if (phase === 'ready') {
    return (
      <section className="page-shell play-page">
        <div className="section-heading">
          <span className="eyebrow">Current Events</span>
          <h1>{requestedDate ? `Daily Challenge: ${formatDate(requestedDate)}` : 'Play the Daily Challenge'}</h1>
          <p>{requestedDate ? 'Play an earlier daily challenge.' : 'Choose a mode to play.'}</p>
        </div>
        <div className="mode-grid">
          {GAME_MODES.map((mode) => {
            let className = 'mode-card';
            if (mode.id === selectedMode) className += ' selected';
            return (
              <button type="button" className={className} disabled={!mode.enabled} key={mode.id} onClick={() => setSelectedMode(mode.id)}>
                <span className="mode-icon">{mode.icon}</span>
                <strong>{mode.name}</strong>
                <span>{mode.description}</span>
                {mode.note && <small>{mode.note}</small>}
              </button>
            );
          })}
        </div>
        <div className="selection-banner">
          <strong>Five rounds. Up to 5,000 points.</strong>
          <span>Read the clue, explore the globe, place your pin, and confirm your guess. Guesses within 100 km earn the full 1,000 points.</span>
        </div>
        {error && <p className="form-message" role="alert">{error}</p>}
        <div className="button-row">
          <button type="button" className="button primary" onClick={() => startGame(selectedMode === 'current' ? 'daily' : 'random', requestedDate, forceReplay, selectedMode)}>{selectedMode !== 'current' ? `Play ${GAME_MODES.find((mode) => mode.id === selectedMode)?.name}` : requestedDate && requestedDate !== getChallengeDate() ? 'Play Selected Challenge' : "Play Today's Challenge"}</button>
          <Link className="button ghost" href="/history">Previous Games</Link>
          <Link className="button ghost" href="/">Back to Home</Link>
        </div>
      </section>
    );
  }

  let gameTitle = 'Daily News Challenge';
  if (game.type === 'random') gameTitle = `${GAME_MODES.find((mode) => mode.id === game.mode)?.name || 'Random News'} Challenge`;

  // shows the five round breakdown and lets you play another random game
  if (phase === 'complete') {
    return (
      <section className="page-shell play-page play-results-page">
        <div className="daily-preview-header results-header">
          <div className="section-heading">
            <span className="eyebrow">{gameTitle} · {formatDate(game.date)}</span>
            <h1>Challenge Complete</h1>
            <p>WOW! Here's how you did</p>
          </div>
          <div className="daily-max-score results-total" aria-label={`Total score ${total} out of 5,000 points`}>
            <span>Total score</span>
            <div><strong>{total.toLocaleString()}</strong><small> / 5,000 points</small></div>
          </div>
        </div>
        <div className="results-dashboard-grid">
          <ol className="game-results-list" role="list">
            {results.map((result, index) => (
              <li className="headline-preview-card result-round" key={result.eventId}>
                <div className="result-round-copy">
                  <div className="result-round-meta">
                    <span className="eyebrow">Round {index + 1}</span>
                    <span>{formatDate(game.events[index].eventDate)}</span>
                  </div>
                  <h2>{game.events[index].headline}</h2>
                  <p>{result.answer.locationName} · {formatDistance(result.distanceKm)} away</p>
                </div>
                <div className="result-round-side">
                  <div className="points-preview"><strong>{result.points.toLocaleString()}</strong><small>/ 1,000 points</small></div>
                  {result.answer.articleUrl && (
                    <a className="button ghost result-article-link" href={result.answer.articleUrl} target="_blank" rel="noopener noreferrer">
                      Learn More <span aria-hidden="true">↗</span>
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <aside className="results-actions" aria-label="Challenge actions">
            <div className="button-row">
              {game.type === 'daily' && <button type="button" className="button primary" onClick={() => startGame('daily', game.date, true)}>Replay This Day</button>}
              <button type="button" className="button ghost" onClick={() => startGame('random', null, false, game.mode || 'current')}>Play Random Game</button>
              <Link className="button ghost" href="/history">Game History</Link>
              <Link className="button ghost" href="/">Back to Home</Link>
              <button type="button" className="button ghost results-leaderboard-button" onClick={() => leaderboardDialogRef.current?.showModal()}>Leaderboard</button>
            </div>
          </aside>
        </div>
        <div className="results-status" aria-live="polite">
          {saveStatus === 'saving' && <p className="muted" role="status">Saving your score to your account...</p>}
          {saveStatus === 'saved' && <p className="muted" role="status">Score saved! <Link href="/history">View your game history</Link>.</p>}
          {saveStatus === 'login' && <p className="muted">Your score is saved in this browser. <Link href={`/login?next=${encodeURIComponent(game.type === 'daily' ? `/play?date=${game.date}` : '/play')}`}>Log in</Link> to add it to your account history.</p>}
          {saveStatus === 'legacy' && <p className="muted">This game was started before account history was enabled. It remains saved locally, but cannot be verified for your account.</p>}
          {saveStatus === 'error' && <div className="form-message" role="alert">{saveMessage} <button type="button" className="button ghost" onClick={() => { saveAttemptRef.current = null; setSaveVersion((n) => n + 1); }}>Retry saving</button></div>}
          {notice && <p className="muted" role="status">{notice}</p>}
          {error && <p className="form-message" role="alert">{error}</p>}
        </div>
        <dialog ref={leaderboardDialogRef} className="results-leaderboard-dialog" aria-labelledby="results-leaderboard-title">
          <div className="results-dialog-header">
            <h2 id="results-leaderboard-title">Leaderboard</h2>
            <form method="dialog"><button type="submit" className="button ghost" autoFocus>Close</button></form>
          </div>
          <div className="leaderboard-container">
            <Leaderboard challengeDate={game?.date} />
          </div>
        </dialog>
      </section>
    );
  }

  const event = game.events[roundIndex];
  const answer = roundResult && roundResult.answer;
  let confirmLabel = 'Confirm Guess';
  if (!guess) confirmLabel = 'Place a Pin First';
  if (phase === 'submitting') confirmLabel = 'Scoring Your Guess...';
  let nextLabel = 'Next Round';
  if (results.length === ROUND_COUNT) nextLabel = 'View Results';


  return (
    <section className="page-shell play-page play-round-page">
    
      <div className="mobile-game-hud">
        <p className="mobile-game-hud-kicker">{gameTitle} · {formatDate(game.date)}</p>
        <div className="mobile-game-hud-row">
          <div className="mobile-game-progress">
            <strong>ROUND {roundIndex + 1} / {ROUND_COUNT}</strong>
            <div className="mobile-game-progress-bars" aria-label={`Round ${roundIndex + 1} of ${ROUND_COUNT}`}>
              {game.events.map((stage, index) => (
                <span
                  key={stage.id}
                  className={index < results.length ? 'is-complete' : index === roundIndex ? 'is-current' : ''}
                  aria-hidden="true"
                />
              ))}
            </div>
          </div>
          <div className="mobile-game-score" aria-label={`Total score ${total} out of 5,000 points`}>
            <strong>{total.toLocaleString()}</strong>
            <small>/ 5,000 PTS</small>
          </div>
        </div>
        {notice && <p className="mobile-game-notice" role="status">{notice}</p>}
      </div>


      <div className="daily-preview-header game-desktop-header">
        <div className="section-heading">
          <span className="eyebrow">{gameTitle} · {formatDate(game.date)}</span>
          <h1>Round {roundIndex + 1} of {ROUND_COUNT}</h1>
        </div>
        <div className="daily-max-score"><strong>{total.toLocaleString()}</strong><span>total / 5,000 points</span></div>
      </div>
      <div className="stage-row game-desktop-stages" aria-label="round progress">
        {game.events.map((stage, index) => {
          let className = 'stage-pill';
          if (index === roundIndex) className += ' active';
          if (index < results.length) className += ' completed';
          let label = 'Upcoming';
          if (index === roundIndex) label = 'Current';
          if (index < results.length) label = `${results[index].points} pts`;
          return <div className={className} key={stage.id}><span>{index + 1}</span><small>{label}</small></div>;
        })}
      </div>
      {notice && <p className="muted game-desktop-notice" role="status">{notice}</p>}

      <div className="game-layout">
        <article className={`feature-card game-clue-card${clueExpanded ? ' is-expanded' : ''}`}>
          <div className="game-event-meta">
            <span className="chip">{event.category || 'Current Events'}</span>
            <span>{formatDate(event.eventDate)}</span>
          </div>
          <h2 className="game-clue-title">{event.headline}</h2>
          <p className="game-clue-summary" id="game-clue-summary">{event.summary}</p>
          <button
            type="button"
            className="game-clue-expand"
            aria-controls="game-clue-summary"
            aria-expanded={clueExpanded}
            onClick={() => setClueExpanded(open => !open)}
          >
            {clueExpanded ? '▲ SHOW LESS' : '▼ READ FULL CLUE'}
          </button>
          {error && <div className="form-message" role="alert">{error}</div>}

          
          {!roundResult && (
            <div className="button-row game-desktop-actions">
              <button type="button" className="button primary full" disabled={!guess || phase !== 'guessing'} onClick={confirmGuess}>{confirmLabel}</button>
            </div>
          )}
          {roundResult && (
            <div className="selection-banner game-desktop-result" aria-live="polite">
              <span className="eyebrow">Correct location</span>
              <h3>{roundResult.answer.locationName}</h3>
              <p>{formatDistance(roundResult.distanceKm)} from your guess</p>
              <strong>{roundResult.points.toLocaleString()} / 1,000 points</strong>
              <button type="button" className="button primary full" onClick={nextRound}>{nextLabel}</button>
            </div>
          )}
        </article>

        <GameMap guess={guess} answer={answer} locked={phase !== 'guessing'} roundKey={event.id} onGuess={placeGuess} />
      </div>

      
      <div className="mobile-game-actionbar">
        {roundResult ? (
          <>
            <div className="mobile-game-result" aria-live="polite">
              <div>
                <span>CORRECT LOCATION</span>
                <strong>{roundResult.answer.locationName}</strong>
                <small>{formatDistance(roundResult.distanceKm)} away</small>
              </div>
              <strong className="mobile-game-earned">+{roundResult.points.toLocaleString()}</strong>
            </div>
            <button type="button" className="button primary mobile-game-submit" onClick={nextRound}>{nextLabel}</button>
          </>
        ) : (
          <>
            <p className="mobile-game-hint" role="status">
              {guess ? '✓ Pin placed — ready to submit' : '⌖ Tap the globe to place your pin'}
            </p>
            <button
              type="button"
              className="button primary mobile-game-submit"
              disabled={!guess || phase !== 'guessing'}
              onClick={confirmGuess}
            >
              {phase === 'submitting' ? 'SCORING YOUR GUESS...' : 'SUBMIT GUESS'}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
