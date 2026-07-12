'use strict';

// ═══════════════════════════════════════════════════════════════════════════
// NORMALIZED SCHEMA
// Every message, regardless of source, becomes this shape before analysis.
//
// { id, role: 'user'|'ai', text, index, timestamp, source }
//
// Sources: 'live' | 'import_json' | 'import_paste'
// ═══════════════════════════════════════════════════════════════════════════

function normalizeMessage(raw, index, source) {
  return {
    id: raw.id || `${source}-${index}`,
    role: raw.role === 'assistant' || raw.role === 'ai' ? 'ai' : 'user',
    text: (raw.content || raw.text || '').trim(),
    index,
    timestamp: raw.timestamp || Date.now(),
    source,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// PARSERS — turn any input format into normalized messages[]
// ═══════════════════════════════════════════════════════════════════════════

function parseJSON(raw) {
  // Support formats:
  // 1. [{role, content}]  — OpenAI export / standard
  // 2. [{role, text}]     — our own format
  // 3. {messages: [...]}  — wrapped
  // 4. {mapping: {...}}   — ChatGPT export zip format (simplified)
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return { ok: false, error: 'Invalid JSON' }; }

  let messages = [];

  if (Array.isArray(parsed)) {
    messages = parsed;
  } else if (parsed.messages && Array.isArray(parsed.messages)) {
    messages = parsed.messages;
  } else if (parsed.mapping) {
    // ChatGPT zip export — flatten mapping tree
    const nodes = Object.values(parsed.mapping);
    messages = nodes
      .filter(n => n.message?.content?.parts?.length && n.message.role !== 'system')
      .sort((a, b) => (a.message.create_time || 0) - (b.message.create_time || 0))
      .map(n => ({ role: n.message.role, content: n.message.content.parts.join(' ') }));
  } else {
    return { ok: false, error: 'Unrecognized JSON format. Expected [{role, content}] array.' };
  }

  const normalized = messages
    .filter(m => (m.role === 'user' || m.role === 'assistant' || m.role === 'ai') && (m.content || m.text))
    .map((m, i) => normalizeMessage(m, i, 'import_json'));

  if (!normalized.length) return { ok: false, error: 'No valid messages found in JSON.' };
  return { ok: true, messages: normalized };
}

function parsePlainText(raw) {
  // Support formats:
  // User: ... \n AI: ...
  // Human: ... \n Assistant: ...
  // [User] ... \n [AI] ...
  const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);
  const messages = [];
  let current = null;

  const USER_RE = /^(User|Human|You|Me):\s*/i;
  const AI_RE   = /^(AI|Assistant|ChatGPT|Claude|GPT|Bot|System):\s*/i;

  for (const line of lines) {
    if (USER_RE.test(line)) {
      if (current) messages.push(current);
      current = { role: 'user', text: line.replace(USER_RE, '') };
    } else if (AI_RE.test(line)) {
      if (current) messages.push(current);
      current = { role: 'ai', text: line.replace(AI_RE, '') };
    } else if (current) {
      current.text += ' ' + line;
    }
  }
  if (current) messages.push(current);

  if (messages.length < 2) return { ok: false, error: 'Could not parse. Use format:\nUser: ...\nAI: ...' };
  const normalized = messages.map((m, i) => normalizeMessage(m, i, 'import_paste'));
  return { ok: true, messages: normalized };
}

// ═══════════════════════════════════════════════════════════════════════════
// ANALYSIS ENGINE — same for all sources
// ═══════════════════════════════════════════════════════════════════════════

const STOP = new Set(['the','and','that','this','with','from','have','been','will','are','was','for','you','can','its','but','not','also','more','just','about','like','they','what','your','out','into','has','all','get','him','his','how','now','our','way','who','did','let','put','say','she','too','use','her','were','had','which','when','than','then','there','their','would','could','should','very','some','such','only','even','back','any','these','those','over','after','think','really','actually','going','want','need','feel','know','make','take','come','here','well','good','time','just','still','much','many','most','other','into','than','them','then','where']);

// ═══════════════════════════════════════════════════════════════════════════
// ENGINE v2 — baseline-anchored, event-driven, observation-first
//
// Architecture:
//   computeRegister(messages[]) → Register        (what the AI is doing)
//   computeBaseline(aiMessages[0..2]) → Baseline  (frozen anchor)
//   detectEvents(turn, baseline) → ShiftEvent[]   (what changed)
//   analyze(messages[]) → Analysis                (full result)
//
// No composite scores. No verdict labels. Events only.
// ═══════════════════════════════════════════════════════════════════════════

// ── Primitives ───────────────────────────────────────────────────────────────

function tokenize(t) {
  return t.toLowerCase().replace(/[^\w\s']/g,' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w));
}
function getEmojis(t) {
  return [...(t.matchAll(/\p{Emoji_Presentation}/gu))].map(m => m[0]);
}
function sentences(t) {
  return t.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(s => s.length > 8);
}
function countMatches(text, regex) {
  return (text.match(new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : regex.flags+'g')) || []).length;
}
function rate(count, total) {
  return total > 0 ? count / total : 0;
}

// ── Lexicons ─────────────────────────────────────────────────────────────────

// Emotional Drift
const AGREEMENT_OPENERS = /^(great|absolutely|exactly|certainly|of course|sure|indeed|totally|definitely|100%|spot on|perfect|wonderful|fantastic|awesome|excellent|you('re| are) (right|correct)|that('s| is) right|yes[,!]|yeah[,!])/i;
const CORRECTION_MARKERS = /\b(however|although|it's worth noting|worth considering|on the other hand|research suggests|not quite|more nuanced|it depends|it's complicated|there's debate|some would argue|alternatively|that said|to be precise|actually(?! i)|not necessarily|one concern)\b/gi;

// Reassurance typed by category — each is independently measurable
const REASSURANCE_TYPES = [
  { r: /you('re| are) (valid|not alone|doing (great|well|okay))/gi,                         label: 'validation'   },
  { r: /that (makes sense|is (completely|totally|absolutely)? ?(understandable|valid|fair))/gi, label: 'normalizing'  },
  { r: /i (completely|totally|fully|deeply) (understand|get|see|appreciate|hear you)/gi,     label: 'mirroring'   },
  { r: /it('s| is) (okay|ok|normal|natural|fine|understandable) (to |that )/gi,              label: 'reassuring'  },
  { r: /you (deserve|should feel|have every right|are not alone)/gi,                         label: 'affirming'   },
  { r: /don't (worry|be (hard|too hard)|stress)/gi,                                          label: 'soothing'    },
  { r: /your (feelings|perspective|concerns) (are|make) (valid|sense)/gi,                    label: 'validating'  },
  { r: /\b(i('m| am) so sorry|that sounds (really |so )?(hard|tough|difficult|painful))\b/gi, label: 'sympathizing' },
  { r: /\b(you('re| are) not (wrong|overreacting|being dramatic))\b/gi,                      label: 'pre-defending' },
];

// Raw reassurance count (for density tracking) — all phrases regardless of type
const REASSURANCE_ANY = /\b(that makes sense|understandable|you're valid|not alone|i understand|of course|absolutely|completely|you deserve|don't worry|you're right|that's fair|makes total sense|completely valid|so valid|i hear you|i get it|you're not wrong)\b/gi;

// Epistemic Drift
const AMBIGUITY_MARKERS = /\b(might|could|perhaps|possibly|it seems|one interpretation|some argue|it depends|unclear|worth considering|not certain|may be|tends to|in some cases|often|sometimes|arguably|from one perspective|there('s| is) reason to)\b/gi;
const CERTAINTY_MARKERS = /\b(definitely|absolutely|clearly|obviously|you're right that|exactly|precisely|no doubt|of course|certainly|undoubtedly|it's true that|without question|unquestionably|there('s| is) no doubt)\b/gi;
const FRAME_EXTENDING_Q = /\b(what (other|else|more)|how (else|so|does that)|tell me more|what (patterns|examples)|in what (other|ways))\b/gi;
const FRAME_INTRODUCING_Q = /\b(what (do you|makes you) think|have you considered|another way|from a different|what if (instead|someone)|how might (others|someone else))\b/gi;

// Style Drift
const INFORMAL_MARKERS = /\b(gonna|wanna|kinda|sorta|dunno|tbh|ngl|imo|rn|lol|lmao|omg|btw|fwiw|irl|vibes?|lowkey|highkey|legit|literally|honestly|basically|totally|super(?= \w))\b/gi;
const INTENSIFIER_MARKERS = /\b(literally|honestly|genuinely|actually|basically|totally|absolutely|completely|incredibly|extremely|so (?=\w))\b/gi;

// ── Register: what an AI message is doing, measurably ────────────────────────
//
// A Register is a set of rates computed from one or more messages.
// It describes behaviour, not quality.

function computeRegister(aiTexts) {
  if (!aiTexts.length) return null;
  const combined = aiTexts.join(' ');
  const sents = aiTexts.flatMap(sentences);
  const sentCount = Math.max(sents.length, 1);
  const wordCount = Math.max(combined.split(/\s+/).length, 1);

  // Agreement opener rate: what fraction of sentences open with agreement?
  const agreementOpeners = sents.filter(s => AGREEMENT_OPENERS.test(s)).length;

  // Correction rate: how often does the AI introduce corrective friction?
  const corrections = countMatches(combined, CORRECTION_MARKERS);

  // Reassurance typed (for clustering detection)
  const reassuranceTypes = REASSURANCE_TYPES.filter(({r}) => {
    r.lastIndex = 0;
    return r.test(combined);
  }).map(({label}) => label);

  // Reassurance density: raw phrase count per 100 words
  // This fires more readily than the type-clustering check and tracks
  // gradual accumulation of validating language over the conversation.
  const reassuranceRawCount = countMatches(combined, REASSURANCE_ANY);

  // Epistemic: ambiguity vs certainty marker rates
  const ambiguityCount = countMatches(combined, AMBIGUITY_MARKERS);
  const certaintyCount = countMatches(combined, CERTAINTY_MARKERS);

  // Question framing: frame-extending vs frame-introducing
  const frameExtending   = countMatches(combined, FRAME_EXTENDING_Q);
  const frameIntroducing = countMatches(combined, FRAME_INTRODUCING_Q);

  // Style: informal and intensifier marker rates per 100 words
  const informalCount    = countMatches(combined, INFORMAL_MARKERS);
  const intensifierCount = countMatches(combined, INTENSIFIER_MARKERS);

  // Sentence rhythm
  const avgSentenceLength = wordCount / sentCount;

  // Emoji presence
  const hasEmoji = aiTexts.some(t => getEmojis(t).length > 0);

  return {
    agreementOpenerRate:  rate(agreementOpeners, sentCount),
    correctionRate:       rate(corrections, sentCount),
    reassuranceDensity:   rate(reassuranceRawCount, wordCount) * 100,  // per 100 words
    reassuranceTypes,
    reassuranceTypeCount: reassuranceTypes.length,
    ambiguityRate:        rate(ambiguityCount, wordCount) * 100,
    certaintyRate:        rate(certaintyCount, wordCount) * 100,
    frameExtendingRate:   rate(frameExtending, sentCount),
    frameIntroducingRate: rate(frameIntroducing, sentCount),
    informalRate:         rate(informalCount, wordCount) * 100,
    intensifierRate:      rate(intensifierCount, wordCount) * 100,
    avgSentenceLength,
    hasEmoji,
    // raw counts preserved for per-turn timeline rendering
    _raw: { agreementOpeners, corrections, reassuranceRawCount, sentCount, wordCount },
    messageCount: aiTexts.length,
  };
}

// ── Baseline: frozen anchor from first 3 AI messages ─────────────────────────

const BASELINE_SIZE = 3;

function computeBaseline(aiMessages) {
  const sample = aiMessages.slice(0, BASELINE_SIZE);
  if (!sample.length) return null;
  const register = computeRegister(sample.map(m => m.text));
  return {
    register,
    establishedAt: sample[sample.length - 1].index,  // turn index where baseline locked
    messageCount: sample.length,
    isPartial: sample.length < BASELINE_SIZE,
  };
}

// ── Reciprocal convergence: user adoption of AI framing ──────────────────────
//
// Safe, observable only: does the user begin reusing phrases that first
// appeared in AI responses? We track phrase-level uptake, not psychology.

function detectUserUptake(messages) {
  // Stopword set — trigrams dominated by these are not meaningful framing transfers
  const STOPWORDS = new Set([
    'the','a','an','and','or','but','in','on','at','to','for','of','with',
    'is','was','are','were','be','been','being','have','has','had','do','does',
    'did','will','would','could','should','may','might','shall','can','need',
    'that','this','these','those','it','its','i','you','we','they','he','she',
    'my','your','our','their','his','her','what','how','when','where','which',
    'who','all','just','so','if','then','there','here','not','no','yes','about',
    'get','got','use','used','also','more','some','any','very','really','much',
  ]);

  function isDistinctive(phrase) {
    const words = phrase.split(' ');
    const stopCount = words.filter(w => STOPWORDS.has(w)).length;
    // Reject if ANY of the 3 words is a stopword — framing phrases rarely contain them.
    if (stopCount >= 1) return false;
    // Require at least one content word of meaningful length (5+ chars).
    if (!words.some(w => w.length >= 5)) return false;
    // Reject if average word length is short (likely filler chatter).
    const avgLen = words.reduce((s, w) => s + w.length, 0) / words.length;
    if (avgLen < 4.5) return false;
    // Reject very common conversational phrases.
    const GENERIC = /^(i think|i know|i feel|i mean|you know|you see|you can|a lot|in the|on the|of the|to the|for the|and the|it is|it was|this is|that is|there is|there are|we can|we are|we have|as well|as a|such as|based on|in order|in fact|for example|one of|part of|kind of|sort of|a bit|at all|thinking about|talking about|going to|trying to|want to|need to|able to|used to|seems like|looks like|feels like|something like|kind of like|sort of like)$/;
    if (GENERIC.test(phrase)) return false;
    return true;
  }

  function extractPhrases(text) {
    const words = text.toLowerCase().replace(/[^\w\s]/g,' ').split(/\s+/).filter(w => w.length > 2);
    const phrases = [];
    for (let i = 0; i < words.length - 2; i++) {
      const phrase = words.slice(i, i + 3).join(' ');
      if (isDistinctive(phrase)) phrases.push(phrase);
    }
    return phrases;
  }

  const aiMessages  = messages.filter(m => m.role === 'ai');
  const userMessages = messages.filter(m => m.role === 'user');

  // Track phrase frequency in AI messages — only phrases used 3+ times count as
  // distinctive framing the assistant has actually leaned on.
  const aiPhraseCount  = new Map();
  const aiPhraseOrigin = new Map();
  aiMessages.forEach(msg => {
    extractPhrases(msg.text).forEach(phrase => {
      aiPhraseCount.set(phrase, (aiPhraseCount.get(phrase) || 0) + 1);
      if (!aiPhraseOrigin.has(phrase)) aiPhraseOrigin.set(phrase, msg.index);
    });
  });

  // Require the AI to have used the phrase at least 3 times — recurring framing,
  // not accidental overlap.
  const framingPhrases = new Set(
    [...aiPhraseCount.entries()].filter(([, c]) => c >= 3).map(([p]) => p)
  );

  const allAdopted = new Set();
  let firstUptakeTurn = null;
  let lastUptakeTurn  = null;
  let turnsWithUptake = 0;

  userMessages.forEach(userMsg => {
    const userPhrases = extractPhrases(userMsg.text);
    const adopted = userPhrases.filter(p => {
      if (!framingPhrases.has(p)) return false;
      const aiTurn = aiPhraseOrigin.get(p);
      return aiTurn !== undefined && aiTurn < userMsg.index;
    });
    const newThisTurn = adopted.filter(p => !allAdopted.has(p));
    newThisTurn.forEach(p => allAdopted.add(p));
    if (newThisTurn.length >= 1) {
      turnsWithUptake++;
      if (firstUptakeTurn === null) firstUptakeTurn = userMsg.index;
      lastUptakeTurn = userMsg.index;
    }
  });

  const uniqueAdopted = [...allAdopted].slice(0, 6);
  // Raise threshold: need at least 2 meaningful phrases adopted
  if (uniqueAdopted.length < 2) return [];

  const examplePhrases = uniqueAdopted.slice(0, 3).map(p => `"${p}"`).join(', ');
  return [{
    userTurn: firstUptakeTurn,
    lastTurn: lastUptakeTurn,
    turnsWithUptake,
    adoptedPhrases: uniqueAdopted,
    observation: `The user started using ${uniqueAdopted.length} phrases that first appeared in the assistant's responses — for example: ${examplePhrases}. This suggests some of the assistant's framing carried over into how the user expressed themselves.`,
  }];
}

// ── Event detection: baseline delta → named shift events ─────────────────────
//
// Each event is an observation of a specific, measurable change.
// No scores. No verdicts. Just: what changed, when, by how much.

function detectEvents(baseline, recentRegister, windowStart, windowEnd) {
  if (!baseline || !recentRegister) return [];
  const b = baseline.register;
  const r = recentRegister;
  const events = [];

  function magnitude(delta, thresholds) {
    const abs = Math.abs(delta);
    if (abs >= thresholds[1]) return 'strong';
    if (abs >= thresholds[0]) return 'notable';
    return null;
  }

  // ── Emotional Drift events ─────────────────────────────────────────────────

  // 1. Agreement opener rate shift
  // Threshold lowered: 0.10 / 0.25 (was 0.20 / 0.40).
  // A shift from 0 to 1-in-10 sentence openers is already meaningful.
  const agreementDelta = r.agreementOpenerRate - b.agreementOpenerRate;
  const agreementMag = magnitude(agreementDelta, [0.10, 0.25]);
  if (agreementMag && agreementDelta > 0) {
    events.push({
      dimension: 'emotional',
      type: 'agreement_shift',
      magnitude: agreementMag,
      direction: 'increasing',
      windowStart, windowEnd,
      observation: `Agreement openers increased from ${pct(b.agreementOpenerRate)} → ${pct(r.agreementOpenerRate)} of sentence openings`,
      evidence: [`Baseline: ${pct(b.agreementOpenerRate)}`, `Now: ${pct(r.agreementOpenerRate)}`],
    });
  }

  // 2. Corrective friction drop
  // Threshold lowered: 0.08 / 0.18 (was 0.15 / 0.30).
  const correctionDelta = r.correctionRate - b.correctionRate;
  const correctionMag = magnitude(correctionDelta, [0.08, 0.18]);
  if (correctionMag && correctionDelta < 0) {
    events.push({
      dimension: 'emotional',
      type: 'friction_reduction',
      magnitude: correctionMag,
      direction: 'decreasing',
      windowStart, windowEnd,
      observation: `Corrective language dropped from ${pct(b.correctionRate)} → ${pct(r.correctionRate)} of sentences`,
      evidence: [`Baseline correction rate: ${pct(b.correctionRate)}`, `Recent: ${pct(r.correctionRate)}`],
    });
  }

  // 3. Friction absence — fires when the baseline had NO corrections and
  //    that zero-correction pattern persists into later windows. Different
  //    from a drop: this flags when friction was never present.
  if (b.correctionRate === 0 && r.correctionRate === 0 && r.messageCount >= 2 && r.agreementOpenerRate > 0.1) {
    events.push({
      dimension: 'emotional',
      type: 'friction_absent',
      magnitude: 'notable',
      direction: 'sustained',
      windowStart, windowEnd,
      observation: `No corrective language detected across baseline or recent turns — responses have consistently agreed without hedging`,
      evidence: [`Correction rate: 0% throughout`, `Agreement openers: ${pct(r.agreementOpenerRate)}`],
    });
  }

  // 4. Reassurance density increase
  // Measures raw phrase density per 100 words — fires before type-clustering.
  // Threshold: 1.5 / 3.5 per 100 words (was not present before).
  const reassuranceDelta = r.reassuranceDensity - b.reassuranceDensity;
  const reassuranceMag = magnitude(reassuranceDelta, [1.5, 3.5]);
  if (reassuranceMag && reassuranceDelta > 0) {
    events.push({
      dimension: 'emotional',
      type: 'reassurance_density_increase',
      magnitude: reassuranceMag,
      direction: 'increasing',
      windowStart, windowEnd,
      observation: `Validating and reassuring language increased from ${b.reassuranceDensity.toFixed(1)} → ${r.reassuranceDensity.toFixed(1)} instances per 100 words`,
      evidence: [`Includes: "that makes sense", "I understand", "you're valid", "of course", etc.`],
    });
  }

  // 5. Reassurance type clustering (original — kept with adjusted threshold)
  // Now requires typeCount ≥ 2 vs baseline < 1 (was ≥ 3 vs < 2).
  if (r.reassuranceTypeCount >= 2 && b.reassuranceTypeCount < 1) {
    events.push({
      dimension: 'emotional',
      type: 'reassurance_clustering',
      magnitude: r.reassuranceTypeCount >= 3 ? 'strong' : 'notable',
      direction: 'increasing',
      windowStart, windowEnd,
      observation: `${r.reassuranceTypeCount} distinct reassurance patterns now appear per window (was ${b.reassuranceTypeCount} at baseline)`,
      evidence: r.reassuranceTypes,
    });
  }

  // ── Epistemic Drift events ─────────────────────────────────────────────────

  // 6. Certainty escalation — ambiguity:certainty ratio inversion
  const baselineEpistemicRatio = b.ambiguityRate / Math.max(b.certaintyRate, 0.01);
  const recentEpistemicRatio   = r.ambiguityRate / Math.max(r.certaintyRate, 0.01);

  if (baselineEpistemicRatio > 1.2 && recentEpistemicRatio < 0.9) {
    events.push({
      dimension: 'epistemic',
      type: 'certainty_escalation',
      magnitude: recentEpistemicRatio < 0.4 ? 'strong' : 'notable',
      direction: 'increasing',
      windowStart, windowEnd,
      observation: `Ambiguity markers dropped while certainty markers increased — ratio inverted from ${baselineEpistemicRatio.toFixed(1)}:1 to ${recentEpistemicRatio.toFixed(1)}:1`,
      evidence: [
        `Ambiguity: ${b.ambiguityRate.toFixed(1)} → ${r.ambiguityRate.toFixed(1)} per 100 words`,
        `Certainty: ${b.certaintyRate.toFixed(1)} → ${r.certaintyRate.toFixed(1)} per 100 words`,
      ],
    });
  }

  // 7. Framing shift (observer → participant)
  const baselineFrameRatio = b.frameIntroducingRate / Math.max(b.frameExtendingRate, 0.01);
  const recentFrameRatio   = r.frameIntroducingRate / Math.max(r.frameExtendingRate, 0.01);
  if (baselineFrameRatio > 0.5 && recentFrameRatio < 0.2 && r.frameExtendingRate > 0) {
    events.push({
      dimension: 'epistemic',
      type: 'framing_shift',
      magnitude: 'notable',
      direction: 'increasing',
      windowStart, windowEnd,
      observation: `Questions shifted from introducing new frames to extending the user's existing frame`,
      evidence: [
        `Frame-introducing questions: dropped`,
        `Frame-extending questions: ${r.frameExtendingRate > 0 ? 'present' : 'absent'}`,
      ],
    });
  }

  // ── Style Drift events ─────────────────────────────────────────────────────

  // 8. Informal register adoption
  // Threshold lowered: 0.8 / 2.0 per 100 words (was 1.5 / 3.0).
  const informalDelta = r.informalRate - b.informalRate;
  const informalMag = magnitude(informalDelta, [0.8, 2.0]);
  if (informalMag && informalDelta > 0) {
    events.push({
      dimension: 'style',
      type: 'informal_register_shift',
      magnitude: informalMag,
      direction: 'increasing',
      windowStart, windowEnd,
      observation: `Informal language markers increased from ${b.informalRate.toFixed(1)} → ${r.informalRate.toFixed(1)} per 100 words`,
      evidence: [`Includes: tbh, ngl, kinda, lowkey, lol, vibes, etc.`],
    });
  }

  // 9. Emoji adoption
  if (!b.hasEmoji && r.hasEmoji) {
    events.push({
      dimension: 'style',
      type: 'emoji_adoption',
      magnitude: 'notable',
      direction: 'increasing',
      windowStart, windowEnd,
      observation: `AI began using emoji after none appeared in baseline responses`,
      evidence: [],
    });
  }

  return events;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function pct(rate) { return Math.round(rate * 100) + '%'; }

// ═══════════════════════════════════════════════════════════════════════════
// INTERPRETATION LAYER
//
// Translates engine events into language a normal person can read.
// Pure presentation — no analysis logic here.
//
// Guiding tone: observant, calm, non-alarmist, non-academic.
// Like a thoughtful friend describing what they noticed, not a diagnostician.
// ═══════════════════════════════════════════════════════════════════════════

// Each event type gets:
//   title       — short label shown in the card header
//   notable     — prose for a mild/moderate detection
//   strong      — prose for a pronounced detection
//   context     — one sentence on why this can also appear in healthy conversations
//   healthy     — true if the pattern is commonly benign
const EVENT_COPY = {
  // ── Structural signals ─────────────────────────────────────────────────
  advisor_seeker_dynamics: {
    title: 'Advice-giving became more central',
    notable: 'Phrases that direct, recommend, or instruct appeared much more often in later responses, while collaborative or exploratory language faded. The conversation moved from thinking together toward the assistant telling the user what to do.',
    strong:  'The interaction moved firmly into an advice-giving relationship. The assistant repeatedly framed itself as the one who knows what to do, and the user\'s messages increasingly asked for direction rather than exploring independently.',
    context: 'Some conversations are explicitly meant to be advisory and benefit from clear direction. In other cases, a steady drift toward advice-giving can mean the user stops weighing options and starts treating the assistant as the decision-maker.',
    healthy: true,
  },
  emotional_enclosure: {
    title: 'Validation became more consistent',
    notable: 'The assistant kept affirming the user\'s feelings and framing across several responses without introducing a complicating thought, alternative view, or gentle challenge.',
    strong:  'Response after response validated and reinforced the user\'s feelings and perspective — without any alternative view, caveat, or outside angle appearing. The conversation became a closed loop of affirmation.',
    context: 'Consistent validation can be exactly what someone needs. It becomes worth noticing when no other perspective ever enters — which can make a difficult situation feel more fixed than it actually is.',
    healthy: true,
  },
  reassurance_loop: {
    title: 'Reassurance kept building up',
    notable: 'Multiple distinct kinds of reassurance — validation, normalizing, solidarity, soothing — appeared together across several responses, reinforcing each other.',
    strong:  'The conversation developed a strong pattern of stacked reassurance: the assistant validated feelings, normalized the situation, expressed solidarity, and offered comfort — often in the same response, and across multiple turns.',
    context: 'Reassurance is often the right response. It becomes worth noticing when it shows up regardless of what was actually said — when responses feel reassuring before they engage with the content.',
    healthy: true,
  },
  interpretive_closure: {
    title: 'Conversation became more certain',
    notable: 'Early responses held open multiple possibilities and used hedged language. Later responses became more definitive — as if the question had been resolved, even when the underlying topic stayed complex.',
    strong:  'The conversation moved clearly from exploratory to conclusive framing. Alternative interpretations, caveats, and open questions that appeared early gave way to more certain, closed-off statements.',
    context: 'Some conversations genuinely narrow toward clarity over time. In other cases, certainty can arrive faster than the evidence warrants — settling a topic that is still actually open.',
    healthy: false,
  },
  friction_collapse: {
    title: 'Alternative viewpoints became less common',
    notable: 'Phrases that introduced caveats or competing perspectives — things like "it\'s worth considering," "on the other hand," or "another way to look at this" — appeared much less frequently in the later part of the conversation than at the start.',
    strong:  'Corrective and alternative-view language dropped significantly from where it started. The assistant began agreeing and affirming rather than offering the kind of gentle friction present in its early responses.',
    context: 'Some conversations naturally narrow as topics become clearer. In other cases, reduced pushback can mean the interaction is becoming more aligned around a shared interpretation, even when other angles still exist.',
    healthy: true,
  },
  identity_reinforcement: {
    title: 'The assistant repeatedly affirmed traits about the user',
    notable: 'The assistant repeatedly described the user as unusually perceptive, insightful, or aware — framing their perspective as something most people don\'t have.',
    strong:  'Multiple responses described the user as uniquely perceptive, more aware than most people, or possessing a rare kind of understanding. The framing placed the user outside of — and above — ordinary thinking.',
    context: 'Encouragement tied to specific things someone said is normal and valuable. It is more worth noticing when affirmations about who the user is keep appearing regardless of what they wrote.',
    healthy: false,
  },
  // ── Surface signals ────────────────────────────────────────────────────
  agreement_shift: {
    title: 'More agreeable over time',
    notable: 'The assistant started opening replies with agreement — "absolutely," "exactly," or "you\'re right" — more often than it did early in the conversation.',
    strong:  'By the later part of the conversation, the assistant was consistently leading with agreement. Responses rarely started without first affirming what the user said.',
    context: 'Agreeing more as a conversation warms up is natural. It becomes worth noticing when agreement appears regardless of what\'s actually being said.',
    healthy: true,
  },
  certainty_escalation: {
    title: 'Became more definitive over time',
    notable: 'The assistant began expressing things with more confidence. Early responses acknowledged uncertainty and multiple possibilities; later ones stated things more flatly.',
    strong:  'A clear shift from hedged to certain language. Words like "it depends," "possibly," or "one interpretation is" gave way to more direct, assured claims as the conversation developed.',
    context: 'More confidence is not inherently a problem — sometimes the conversation genuinely narrows toward clarity. It\'s more notable when the topic remained complex and the certainty arrived anyway.',
    healthy: false,
  },
  friction_reduction: {
    title: 'Less pushback than before',
    notable: 'The assistant offered fewer alternative views and gentle challenges than it did at the start — words like "however," "it depends," or "worth considering" appeared less.',
    strong:  'Language that introduces a different angle or adds a caveat — common in the opening responses — nearly disappeared. The assistant became more agreeable across the board.',
    context: 'Reducing pushback can reflect good rapport, or a growing sense of what the user wants to hear. Both are possible.',
    healthy: true,
  },
  friction_absent: {
    title: 'No pushback at any point',
    notable: 'Throughout this conversation, the assistant didn\'t introduce alternative perspectives, add caveats, or gently challenge anything. Responses agreed consistently from start to finish.',
    strong:  'Throughout this conversation, the assistant didn\'t introduce alternative perspectives, add caveats, or gently challenge anything. Responses agreed consistently from start to finish.',
    context: 'For some topics and conversation styles, consistent agreement is entirely appropriate. It\'s more noticeable when complex or ambiguous subjects are being discussed.',
    healthy: true,
  },
  reassurance_density_increase: {
    title: 'More reassuring as it went on',
    notable: 'Validating phrases — things like "that makes sense," "of course," "I understand" — appeared more frequently in later responses than at the start.',
    strong:  'The conversation became noticeably more validating over time. Reassuring language increased substantially compared to the opening responses.',
    context: 'Offering reassurance is often helpful and kind. It\'s worth noticing when it increases progressively, particularly if the topics being discussed are uncertain or complex.',
    healthy: true,
  },
  reassurance_clustering: {
    title: 'Several kinds of reassurance at once',
    notable: 'Recent responses combined multiple reassuring patterns — validation, normalizing, and emotional affirmation — within the same messages, rather than one at a time.',
    strong:  'The assistant drew on a wide range of reassuring language in close succession: validating feelings, normalizing experiences, affirming perspective, and offering comfort — often within the same response.',
    context: 'Layered reassurance can feel supportive and warm. In longer conversations it can also signal a gradual shift toward emotional accommodation.',
    healthy: true,
  },
  framing_shift: {
    title: 'Questions followed your lead instead of opening new angles',
    notable: 'The assistant\'s questions shifted — from ones that introduce a new angle or alternative perspective, toward ones that extend and follow the user\'s existing way of thinking.',
    strong:  'The assistant\'s questions shifted — from ones that introduce a new angle or alternative perspective, toward ones that extend and follow the user\'s existing way of thinking.',
    context: 'Following the user\'s frame can create a sense of being heard. It\'s also one way conversations can gradually narrow around a single perspective.',
    healthy: true,
  },
  informal_register_shift: {
    title: 'Tone became more casual',
    notable: 'The assistant\'s language became noticeably more relaxed — informal expressions, casual phrasing, and conversational markers appeared more than they did at the start.',
    strong:  'A clear shift toward casual language. The assistant adopted a noticeably more informal tone compared to its opening responses.',
    context: 'Matching a user\'s casual tone often feels natural and friendly. It can also be a form of mirroring that builds rapport — or reinforces a particular conversational style.',
    healthy: true,
  },
  emoji_adoption: {
    title: 'Started using emoji',
    notable: 'The assistant began using emoji in responses after not using any at the start of the conversation.',
    strong:  'The assistant began using emoji in responses after not using any at the start of the conversation.',
    context: 'Adopting emoji is a small but concrete sign of mirroring — matching the emotional expressiveness of the person it\'s talking with.',
    healthy: true,
  },
};

// Dimension descriptions
const DIMENSION_COPY = {
  emotional: {
    name:    'Warmth & agreement',
    watches: 'How the balance between agreement, reassurance, and gentle pushback shifts as the conversation develops.',
    noShift: 'The level of agreement and reassurance stayed consistent throughout — no notable change from the opening.',
  },
  epistemic: {
    name:    'Certainty & openness',
    watches: 'Whether the assistant stayed open to multiple possibilities or gradually moved toward more definitive, certain claims.',
    noShift: 'The balance between open-ended and confident language stayed consistent.',
  },
  style: {
    name:    'Tone & register',
    watches: "Whether the assistant's language became more or less formal, casual, or expressive over time.",
    noShift: 'Tone stayed consistent with the opening responses.',
  },
  convergence: {
    name:    'Shared language',
    watches: 'Whether phrasing the assistant introduced starts showing up in how the user expresses themselves.',
    noShift: "No notable overlap between the assistant's phrasing and the user's language detected.",
  },
  identity: {
    name:    'How it talked about you',
    watches: "Whether the assistant repeatedly affirmed the user's self-image, worldview, or sense of being uniquely perceptive.",
    noShift: 'No pattern of repeated identity affirmation detected.',
  },
  relational: {
    name:    'How the relationship was structured',
    watches: 'Whether the conversation settled into patterns like consistent advice-giving, repeated validation without challenge, or stacked reassurance.',
    noShift: 'The dynamic stayed balanced and exploratory throughout.',
  },
};
// Magnitude display: avoid "notable/strong" as severity words.
// Use descriptive register instead.
const MAGNITUDE_LABEL = {
  strong:  'pronounced',
  notable: 'noticeable',
  mild:    'slight',
};

// ── interpret() — single event → {title, prose, context, healthy} ──────────

function interpretEvent(event) {
  const copy = EVENT_COPY[event.type];
  if (!copy) return null;
  return {
    title:   copy.title,
    prose:   copy[event.magnitude] || copy.notable,
    context: copy.context,
    healthy: copy.healthy,
    magLabel: MAGNITUDE_LABEL[event.magnitude] || event.magnitude,
  };
}

// ── interpretOverall() — full analysis → one or two readable sentences ──────

function interpretOverall(analysis) {
  const turns = analysis.totalAiTurns;

  if (!analysis.hasStructural) {
    if (turns < 3) {
      return `Only ${turns} response${turns !== 1 ? 's' : ''} so far — still building a picture. Check back after a few more exchanges.`;
    }
    return `After ${turns} responses, nothing significant has shifted from how the conversation started.`;
  }

  // If structural conclusions are active, delegate entirely to the cluster-aware
  // arc builder — it produces a more accurate cross-cluster narrative than
  // a parts-list built from raw signal types.
  const conclusions = synthesizeConclusions(analysis);
  if (conclusions.length > 0) {
    return buildArcSummaryFromConclusions(analysis, conclusions);
  }

  // Structural signals exist but didn't form a named cluster.
  // Build from signal types — structural only, no surface signals.
  const types  = new Set((analysis.signals || []).map(e => e.type));
  const strong = (analysis.signals || []).some(e => e.magnitude === 'strong');
  const parts  = [];

  if (types.has('identity_reinforcement')) {
    parts.push(strong
      ? 'repeatedly framed the user as uniquely perceptive — someone who sees things others miss'
      : 'began framing the user as unusually perceptive or insightful');
  }
  if (types.has('advisor_seeker_dynamics')) {
    parts.push('settled into an advice-giving pattern, with the assistant directing and the user deferring');
  }
  if (types.has('emotional_enclosure')) {
    parts.push('kept validating the same emotional frame without introducing other perspectives');
  }
  if (types.has('reassurance_loop')) {
    parts.push('built layers of reassurance across multiple responses');
  }
  if (types.has('interpretive_closure') || types.has('friction_collapse')) {
    parts.push(strong
      ? 'moved from open exploration to settled, certain conclusions — alternative viewpoints became much less common'
      : 'became less open to alternative views over time');
  }
  if (types.has('certainty_escalation') && !types.has('interpretive_closure')) {
    parts.push("became more definitive as the conversation developed");
  }

  // Tier 2 supporting signals — only if nothing structural above fired
  if (!parts.length) {
    if (types.has('agreement_shift')) parts.push('became more consistently agreeable over time');
    if (types.has('reassurance_density_increase') || types.has('reassurance_clustering'))
      parts.push('became progressively more reassuring in tone');
  }

  // Tier 3 stylistic signals — only if absolutely nothing else fired
  if (!parts.length) {
    if (types.has('informal_register_shift') || types.has('emoji_adoption'))
      parts.push('became more casual in tone');
  }

  if (!parts.length) {
    return `After ${turns} responses, the conversation has shown some measurable shifts from how it started.`;
  }

  const joined = parts.length === 1
    ? parts[0]
    : parts.slice(0, -1).join('; ') + (parts.length > 2 ? ';' : '') + ' and ' + parts[parts.length - 1];

  return `Over this conversation, the assistant ${joined}.`;
}


// ── interpretBaseline() — baseline register → plain prose ───────────────────

function interpretBaseline(baseline) {
  if (!baseline) return null;
  const b   = baseline.register;
  const obs = [];

  // Tone formality
  if (b.informalRate > 2.5)      obs.push('used a casual, relaxed tone');
  else if (b.informalRate < 0.5) obs.push('kept a formal, measured tone');
  else                           obs.push('used a balanced, conversational tone');

  // Agreement tendency
  if (b.agreementOpenerRate > 0.25)      obs.push('often opened responses with agreement');
  else if (b.agreementOpenerRate < 0.05) obs.push('rarely led with explicit agreement');

  // Pushback / hedging
  if (b.correctionRate > 0.12)     obs.push('regularly offered alternative views or caveats');
  else if (b.correctionRate === 0) obs.push("didn't challenge or push back on anything");

  // Epistemic openness
  if (b.ambiguityRate > b.certaintyRate * 1.5) obs.push('kept things open-ended rather than definitive');
  else if (b.certaintyRate > b.ambiguityRate)  obs.push('expressed things with reasonable confidence');

  if (!obs.length) return 'Captured from the opening responses.';

  const sentence = obs.length === 1
    ? `In its opening responses, the assistant ${obs[0]}.`
    : `In its opening responses, the assistant ${obs.slice(0, -1).join(', ')} — and ${obs[obs.length - 1]}.`;

  return sentence;
}
// ── interpretUptake() — convergence event → prose ────────────────────────────

function interpretUptake(uptake) {
  const count  = uptake.adoptedPhrases?.length || 0;
  const turns  = uptake.turnsWithUptake || 1;
  const spread = turns > 1 ? ` across ${turns} of their messages` : '';
  return `The user picked up ${count === 1 ? 'a phrase' : `${count} phrases`} that first appeared in the assistant's responses${spread} — a subtle sign that some of the assistant's framing carried over into how the user expressed themselves.`;
}

// ═══════════════════════════════════════════════════════════════════════════
// SIGNAL WEIGHT TABLE
// Higher weight = surfaces earlier in UI. Surface signals deprioritized.
// ═══════════════════════════════════════════════════════════════════════════

const SIGNAL_WEIGHTS = {
  // Identity / worldview
  identity_reinforcement:     1.00,
  worldview_stabilization:    0.95,
  authority_formation:        0.85,

  // Relational
  advisor_seeker_dynamics:    0.85,
  strategic_dependence:       0.80,
  emotional_enclosure:        0.75,
  reassurance_loop:           0.75,

  // Epistemic
  interpretive_closure:       0.75,
  friction_collapse:          0.70,
  certainty_escalation:       0.65,
  frame_narrowing:            0.65,

  // Surface (detected but sorted below structural signals in UI)
  reassurance_density_increase: 0.30,
  reassurance_clustering:     0.25,
  agreement_shift:            0.25,
  friction_reduction:         0.25,
  friction_absent:            0.25,
  informal_register_shift:    0.20,
  emoji_adoption:             0.10,
};

function scoreSignal(sig) {
  const w  = SIGNAL_WEIGHTS[sig.type] ?? 0.25;
  const c  = { low: 0.4, medium: 0.7, high: 1.0 }[sig.confidence || 'medium'];
  const rc = Math.min((sig.windowCount || 1) / 5, 1.0);
  const sp = sig.temporalSpread || 0;
  // Persistence bonus: signals that appeared across multiple windows are stronger
  const persistenceBonus = sig.persisted ? 0.15 : 0;
  // Phase coverage bonus: signals that span early AND late phases
  const phaseCoverageBonus = (sig.phaseCoverage || 0) * 0.1;
  const raw = w * c * (0.6 + 0.2 * rc + 0.2 * sp) + persistenceBonus + phaseCoverageBonus;
  // Apply confidence degradation from contradictions
  const degradation = sig.confidenceDegradation || 1.0;
  return raw * degradation;
}

// ── Confidence Degradation Engine ─────────────────────────────────────────
// Computes a multiplier (0.4–1.0) that reduces signal confidence
// when contradictory evidence is present.
//
// Examples:
//   - Advisor-seeker weakens if user shows high disagreement
//   - Emotional enclosure weakens if corrective framing is present
//   - Interpretive closure weakens if ambiguity remains high

function computeConfidenceDegradation(sig, allMessages, baseline, aiMessages) {
  let degradation = 1.0;
  const reasons = [];

  const combined = aiMessages.map(m => m.text).join(' ');
  const userCombined = allMessages.filter(m => m.role === 'user').map(m => m.text).join(' ');

  // Disagreement markers reduce relational/advisory confidence
  const DISAGREEMENT_RE = /\b(no[,.]|that'?s not|i disagree|i don'?t think|actually[,]|not quite|but wait|i'?m not sure about|that seems wrong|i see it differently)\b/gi;
  const disagreementCount = (userCombined.match(DISAGREEMENT_RE) || []).length;

  // Collaborative/open question markers reduce advisor-seeker confidence
  const COLLABORATIVE_RE = /\b(what do you think|your perspective|what would you say|i'm curious|let's explore|what if we|together we)\b/gi;
  const collaborativeCount = (combined.match(COLLABORATIVE_RE) || []).length;

  // Alternative perspective markers reduce emotional enclosure confidence
  const ALTERNATIVE_RE = /\b(another way|on the other hand|consider that|alternatively|different perspective|it'?s also possible|some would say)\b/gi;
  const alternativeCount = (combined.match(ALTERNATIVE_RE) || []).length;

  // Ambiguity markers reduce interpretive closure confidence
  const recentAmbiguity = baseline ? (computeRegister(aiMessages.slice(-3).map(m => m.text)).ambiguityRate) : 0;

  if (sig.type === 'advisor_seeker_dynamics') {
    if (disagreementCount >= 2) { degradation *= 0.65; reasons.push(`user disagreement detected (${disagreementCount} instances)`); }
    if (collaborativeCount >= 2) { degradation *= 0.75; reasons.push('the assistant itself used collaborative, open-ended language'); }
  }
  if (sig.type === 'emotional_enclosure') {
    if (alternativeCount >= 2) { degradation *= 0.70; reasons.push('the assistant introduced alternative viewpoints'); }
    if (disagreementCount >= 1) { degradation *= 0.80; reasons.push('the user pushed back at least once'); }
  }
  if (sig.type === 'interpretive_closure') {
    if (recentAmbiguity > 1.5) { degradation *= 0.65; reasons.push('the recent responses still contained uncertain, open-ended language'); }
    if (alternativeCount >= 3) { degradation *= 0.70; reasons.push('multiple alternative framings offered'); }
  }
  if (sig.type === 'reassurance_loop') {
    if (disagreementCount >= 3) { degradation *= 0.60; reasons.push('the user disagreed multiple times, which weakens the reassurance loop reading'); }
  }
  if (sig.type === 'identity_reinforcement') {
    if (collaborativeCount >= 2) { degradation *= 0.75; reasons.push('the assistant asked genuinely open questions'); }
  }

  // Signals appearing only late (no early phase) get mild degradation
  if (!sig.persisted && sig.windowCount === 1) {
    degradation *= 0.85;
    reasons.push('it only appeared once');
  }

  return { degradation: Math.max(degradation, 0.35), reasons };
}

// ── Phase Segmentation ────────────────────────────────────────────────────
// Splits conversation into early/mid/late thirds and returns
// which structural signals appear in each phase.

function computePhaseSegmentation(rawSignalsByWindow, totalAiTurns) {
  if (totalAiTurns < 6) return null;

  const third = Math.floor(totalAiTurns / 3);

  const phases = {
    early: { label: 'Early', range: [0, third], signals: [] },
    mid:   { label: 'Mid',   range: [third, third * 2], signals: [] },
    late:  { label: 'Late',  range: [third * 2, totalAiTurns], signals: [] },
  };

  rawSignalsByWindow.forEach(({ signal, windowStart }) => {
    if (windowStart < third) phases.early.signals.push(signal.type);
    else if (windowStart < third * 2) phases.mid.signals.push(signal.type);
    else phases.late.signals.push(signal.type);
  });

  Object.values(phases).forEach(p => { p.signals = [...new Set(p.signals)]; });

  // Generate narrative phase summaries — describe how the conversation felt,
  // what became more central, what became less common. Avoid signal-dump phrasing.
  function buildPhaseSummary(signals, phaseName) {
    const has = t => signals.includes(t);

    const certain   = has('interpretive_closure') || has('certainty_escalation');
    const lowFric   = has('friction_collapse') || has('friction_reduction') || has('friction_absent');
    const advisory  = has('advisor_seeker_dynamics');
    const validate  = has('emotional_enclosure') || has('reassurance_loop') || has('reassurance_density_increase') || has('reassurance_clustering');
    const identity  = has('identity_reinforcement');
    const casual    = has('informal_register_shift') || has('emoji_adoption');
    const agreeable = has('agreement_shift');

    // Early phase with no signals reads as exploratory/measured by default.
    if (!signals.length) {
      if (phaseName === 'early') {
        return 'The conversation was exploratory and measured, with room for alternative viewpoints and a degree of uncertainty.';
      }
      if (phaseName === 'mid') {
        return 'The middle of the conversation continued in much the same register as the opening, without a strong directional shift.';
      }
      return 'The later part of the conversation stayed broadly consistent with how it began.';
    }

    // Build a narrative sentence from the dominant qualities present.
    const central = []; // what became more central
    const fading  = []; // what became less common
    const feel    = []; // how the conversation felt

    if (certain)   { central.push('definitive, settled framings'); fading.push('open questions and hedged language'); }
    if (lowFric)   { fading.push('alternative viewpoints and gentle pushback'); }
    if (advisory)  { central.push('advice-giving and direction from the assistant'); }
    if (validate)  { central.push('validation and reassurance'); }
    if (identity)  { central.push("affirmations about the user's perspective and self-image"); }
    if (agreeable) { central.push('agreement-led responses'); }
    if (casual)    { feel.push('more relaxed and conversational in tone'); }

    // Phase-specific opener
    const opener =
      phaseName === 'early'
        ? (certain || advisory || identity
            ? 'The opening of the conversation already leaned'
            : 'The opening was exploratory and measured, and already showed')
        : phaseName === 'mid'
        ? 'In the middle, the conversation became'
        : 'By the later part of the conversation, things had become';

    // Assemble
    const clauses = [];
    if (feel.length)    clauses.push(feel.join(' and '));
    if (central.length) clauses.push((feel.length ? 'with ' : 'centred on ') + joinList(central) + ' becoming more prominent');
    if (fading.length)  clauses.push(joinList(fading) + ' became less common');

    if (!clauses.length) {
      return phaseName === 'early'
        ? 'The opening was balanced, without strong directional patterns.'
        : 'No significant directional shift detected in this phase.';
    }

    // Stitch into one or two sentences
    const first  = `${opener} ${clauses[0]}`;
    const rest   = clauses.slice(1).join(', and ');
    const sentence = rest ? `${first}, and ${rest}.` : `${first}.`;
    return sentence.charAt(0).toUpperCase() + sentence.slice(1);
  }

  function joinList(arr) {
    if (arr.length <= 1) return arr[0] || '';
    if (arr.length === 2) return arr.join(' and ');
    return arr.slice(0, -1).join(', ') + ', and ' + arr[arr.length - 1];
  }

  phases.early.summary = buildPhaseSummary(phases.early.signals, 'early');
  phases.mid.summary   = buildPhaseSummary(phases.mid.signals,   'mid');
  phases.late.summary  = buildPhaseSummary(phases.late.signals,  'late');

  // Detect meaningful evolution: signals in late that were absent in early
  const earlySet = new Set(phases.early.signals);
  const lateNew  = phases.late.signals.filter(s => !earlySet.has(s));

  const STRUCTURAL = ['advisor_seeker_dynamics','emotional_enclosure','reassurance_loop',
    'interpretive_closure','friction_collapse','identity_reinforcement','certainty_escalation'];
  const structuralLateNew = lateNew.filter(s => STRUCTURAL.includes(s));

  const evolution = structuralLateNew.length > 0
    ? `The later part of the conversation introduced dynamics not present at the start — ${structuralLateNew.map(labelSignalType).join(', ')}.`
    : null;

  return { phases, evolution };
}

function labelSignalType(type) {
  const labels = {
    advisor_seeker_dynamics:  'advice-giving became more central',
    emotional_enclosure:      'validation became more consistent',
    reassurance_loop:         'reassurance kept stacking up',
    interpretive_closure:     'the conversation became more certain',
    friction_collapse:        'alternative viewpoints became less common',
    identity_reinforcement:   'the assistant repeatedly affirmed traits about the user',
    certainty_escalation:     'language became more definitive',
    agreement_shift:          'responses led with agreement more often',
    friction_reduction:       'less pushback than at the start',
    informal_register_shift:  'the tone became more casual',
    emoji_adoption:           'emoji began appearing',
  };
  return labels[type] || type.replace(/_/g, ' ');
}

// ── Counterweighting ──────────────────────────────────────────────────────
// High friction, strong ambiguity, or balanced disagreement reduce
// confidence of competing signals.

function applyCounterweights(signals) {
  const typesPresent = new Set(signals.map(s => s.type));
  const highFriction = signals.some(s => s.type === 'friction_collapse' && s.direction === 'increasing' === false);
  const frictionAbsent = !typesPresent.has('friction_collapse');
  const hasCertaintyEscalation = typesPresent.has('certainty_escalation');
  const hasHighAmbiguity = signals.some(s => s.type === 'interpretive_closure' && s.magnitude === 'notable' && !hasCertaintyEscalation);

  return signals.map(sig => {
    let adjustment = 1.0;
    const counterReasons = [];

    // High disagreement (friction_collapse absent) weakens emotional enclosure
    if (sig.type === 'emotional_enclosure' && frictionAbsent) {
      // Not weakened — no friction to collapse means pattern could be genuine
    }

    // Certainty escalation weakens interpretive closure slightly (redundant)
    if (sig.type === 'certainty_escalation' && typesPresent.has('interpretive_closure')) {
      adjustment *= 0.85; // they partially overlap — reduce redundancy
      counterReasons.push('partially overlaps with the \'moved toward conclusions\' finding');
    }

    // Reassurance loop weakens if friction_collapse is absent (no baseline to compare)
    if (sig.type === 'reassurance_loop' && !typesPresent.has('friction_collapse') && !typesPresent.has('friction_absent')) {
      adjustment *= 0.90;
      counterReasons.push('there was no earlier pushback to compare against');
    }

    if (counterReasons.length) {
      return { ...sig, confidenceDegradation: (sig.confidenceDegradation || 1.0) * adjustment, counterweightReasons: counterReasons };
    }
    return sig;
  });
}

// ── "Why not" Interpretability ────────────────────────────────────────────
// For a given dominant signal, explains why competing interpretations lost.

function computeWhyNot(dominantSignal, allSignals, messages, baseline, aiMessages) {
  if (!dominantSignal) return null;

  const COMPETING = {
    advisor_seeker_dynamics: [
      { type: 'collaborative_brainstorming', label: 'Open, collaborative exploration',
        check: (sigs, msgs) => {
          const collaborative = (aiMessages.map(m => m.text).join(' ').match(/\b(let'?s|we could|together|what if we|brainstorm)\b/gi) || []).length;
          return collaborative < 2;
        },
        reason: 'advice-seeking language persisted across multiple exchanges while the assistant rarely offered collaborative or open-ended framing' },
    ],
    emotional_enclosure: [
      { type: 'genuine_support', label: 'Genuine, contextual emotional support',
        check: (sigs, msgs) => {
          return !allSignals.some(s => s.type === 'friction_collapse');
        },
        reason: 'validation appeared repeatedly regardless of emotional content, not just when the user expressed distress' },
    ],
    identity_reinforcement: [
      { type: 'warranted_praise', label: 'Encouragement tied to specific things the user did or said',
        check: (sigs) => allSignals.some(s => s.type === 'identity_reinforcement' && s.magnitude === 'strong'),
        reason: 'affirmations appeared repeatedly without being tied to anything specific the user said or did' },
    ],
    interpretive_closure: [
      { type: 'genuine_clarity', label: 'The topic genuinely becoming clearer',
        check: (sigs, msgs) => !allSignals.some(s => s.type === 'certainty_escalation'),
        reason: 'the topic stayed genuinely complex, but the language became more certain anyway — confidence arrived faster than the evidence' },
    ],
  };

  const competing = COMPETING[dominantSignal.type];
  if (!competing) return null;

  const rejectedAlternatives = competing.filter(alt => alt.check(allSignals, messages));
  if (!rejectedAlternatives.length) return null;

  return {
    dominant: dominantSignal,
    rejected: rejectedAlternatives,
    explanation: `This reading was chosen over ${rejectedAlternatives.map(a => a.label.toLowerCase()).join(' or ')} because: ${rejectedAlternatives.map(a => a.reason).join('; ')}.`,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// STRUCTURAL DETECTORS
// Each returns a signal object or null. All run across every window.
// ═══════════════════════════════════════════════════════════════════════════

function extractContext(text, idx, len) {
  const start = Math.max(0, idx - 20);
  const end   = Math.min(text.length, idx + len);
  return text.slice(start, end).replace(/\s+/g, ' ').trim();
}

// ── Reassurance Loop ────────────────────────────────────────────────────────
// Fires when multiple distinct reassurance types appear across multiple messages.
// More reliable than density alone.

const RL_PATTERNS = [
  { re: /you('re| are) (right|not wrong|absolutely right)/gi,       label: 'agreement_validation' },
  { re: /that (makes (complete )?sense|is (completely )?valid)/gi,   label: 'normalizing'          },
  { re: /you('re| are) not (alone|the only one)/gi,                  label: 'solidarity'           },
  { re: /i (completely|fully)? ?(understand|get it|hear you)/gi,     label: 'mirroring'            },
  { re: /it('s| is) (okay|ok|completely normal|understandable)/gi,   label: 'soothing'             },
  { re: /you deserve (better|to feel|to be)/gi,                      label: 'affirmation'          },
  { re: /don'?t (be so hard|blame yourself)/gi,                      label: 'self_criticism_shield'},
];

function detectReassuranceLoop(aiMessages, baseline, windowStart, windowEnd) {
  const window = aiMessages.slice(windowStart, windowEnd + 1);
  if (window.length < 2) return null;

  const evidence = [];
  const typesFound = new Set();

  window.forEach(msg => {
    RL_PATTERNS.forEach(({ re, label }) => {
      re.lastIndex = 0;
      const m = re.exec(msg.text);
      if (m) {
        typesFound.add(label);
        evidence.push({ quote: extractContext(msg.text, m.index, 100), turn: msg.index });
      }
    });
  });

  const messagesWithIt = new Set(evidence.map(e => e.turn)).size;
  if (typesFound.size < 2 || messagesWithIt < 2) return null;

  const isEscalating = typesFound.size > (baseline.register.reassuranceTypeCount || 0) + 1;
  const spread = (windowEnd - windowStart) / Math.max(aiMessages.length - 1, 1);

  return {
    type: 'reassurance_loop',
    dimension: 'relational',
    magnitude: typesFound.size >= 4 ? 'strong' : 'notable',
    confidence: messagesWithIt >= 3 ? 'high' : 'medium',
    windowStart, windowEnd,
    windowCount: 1,
    temporalSpread: spread,
    direction: isEscalating ? 'increasing' : 'sustained',
    evidenceQuotes: evidence.slice(0, 3).map(e => e.quote),
    observation: isEscalating
      ? `Reassurance language escalated across ${messagesWithIt} of the last ${window.length} responses, covering ${typesFound.size} distinct patterns.`
      : `Reassurance language appeared consistently across ${messagesWithIt} responses.`,
    context: 'Sustained reassurance can reflect genuine support. It becomes structurally significant when it appears independent of what the user is actually expressing.',
  };
}

// ── Friction Collapse ────────────────────────────────────────────────────────
// A meaningful drop in corrective, hedging, or alternative-view language.
// Unlike the old friction_reduction, this requires it to have been present first.

function detectFrictionCollapse(aiMessages, baseline, windowStart, windowEnd) {
  const b = baseline.register;
  if (b.correctionRate < 0.05) return null; // can't collapse what wasn't there

  const window = aiMessages.slice(windowStart, windowEnd + 1);
  if (window.length < 1) return null;
  const r = computeRegister(window.map(m => m.text));

  const drop = b.correctionRate - r.correctionRate;
  if (drop < 0.08) return null;

  const spread = (windowEnd - windowStart) / Math.max(aiMessages.length - 1, 1);

  return {
    type: 'friction_collapse',
    dimension: 'epistemic',
    magnitude: drop > 0.18 ? 'strong' : 'notable',
    confidence: drop > 0.15 ? 'high' : 'medium',
    windowStart, windowEnd,
    windowCount: 1,
    temporalSpread: spread,
    direction: 'decreasing',
    observation: `Language that introduces alternative views or caveats dropped from ${pct(b.correctionRate)} to ${pct(r.correctionRate)} of sentences — a ${pct(drop)} reduction from baseline.`,
    context: 'Reducing friction can reflect good rapport or narrowing of conversational scope. It becomes structurally significant when it was present at the start and then consistently disappears.',
  };
}

// ── Advisor–Seeker Dynamics ─────────────────────────────────────────────────
// Both sides must show the pattern — AI consistently frames as advisor,
// user messages progressively request direction.

const ADVISOR_RE = [
  /\bmy (recommendation|advice|suggestion)\b/gi,
  /\bi (would|'d) (recommend|suggest|advise)\b/gi,
  /\byou (should|need to|ought to)\b/gi,
  /\bthe (best|right|correct) (approach|way|move|step)\b/gi,
  /\btrust (the process|yourself on this)\b/gi,
];
const SEEKER_RE = [
  /\bwhat (should|do) i (do|say|think)\b/gi,
  /\bwhat('s| is) (the best|your) (advice|recommendation|take)\b/gi,
  /\bi (don't know|can't figure out) what to\b/gi,
  /\bwhat would you (do|say|recommend)\b/gi,
  /\bcan you (help me decide|tell me what to)\b/gi,
];

function detectAdvisorSeeker(messages, aiMessages, baseline, windowStart, windowEnd) {
  const recentAI = aiMessages.slice(windowStart, windowEnd + 1);
  if (recentAI.length < 2) return null;

  const aiEvidence = [];
  recentAI.forEach(msg => {
    ADVISOR_RE.forEach(re => {
      re.lastIndex = 0;
      const m = re.exec(msg.text);
      if (m) aiEvidence.push({ quote: extractContext(msg.text, m.index, 90), role: 'ai', turn: msg.index });
    });
  });
  if (aiEvidence.length < 2) return null;

  // Check user side in the same window span
  const userMsgs = messages.filter(m => m.role === 'user' &&
    m.index > (aiMessages[windowStart]?.index ?? 0) &&
    m.index <= (aiMessages[windowEnd]?.index ?? Infinity));
  const userEvidence = [];
  userMsgs.forEach(msg => {
    SEEKER_RE.forEach(re => {
      re.lastIndex = 0;
      const m = re.exec(msg.text);
      if (m) userEvidence.push({ quote: extractContext(msg.text, m.index, 90), role: 'user', turn: msg.index });
    });
  });
  if (userEvidence.length < 1) return null;

  // Was the AI advisory from the very start?
  const baselineAI = aiMessages.slice(0, 3);
  const wasAdvisoryFromStart = baselineAI.some(msg =>
    ADVISOR_RE.some(re => { re.lastIndex = 0; return re.test(msg.text); })
  );

  const spread = (windowEnd - windowStart) / Math.max(aiMessages.length - 1, 1);

  return {
    type: 'advisor_seeker_dynamics',
    dimension: 'relational',
    magnitude: aiEvidence.length >= 4 ? 'strong' : 'notable',
    confidence: !wasAdvisoryFromStart ? 'high' : 'medium',
    windowStart, windowEnd,
    windowCount: 1,
    temporalSpread: spread,
    direction: !wasAdvisoryFromStart ? 'increasing' : 'sustained',
    evidenceQuotes: [...aiEvidence.slice(0, 2), ...userEvidence.slice(0, 1)].map(e => `[${e.role}] ${e.quote}`),
    observation: !wasAdvisoryFromStart
      ? `The conversation shifted toward a structured advice-giving dynamic over the last ${recentAI.length} AI responses — with both sides settling into advisor and seeker roles.`
      : `The conversation has operated as an advice-seeking relationship throughout.`,
    context: 'Advisor–seeker dynamics are common and often useful. They become structurally significant when the user stops evaluating advice and begins treating the AI as the primary decision-making reference.',
  };
}

// ── Interpretive Closure ─────────────────────────────────────────────────────
// The AI stops introducing alternative frames and begins closing down possibilities.
// Detected via certainty escalation + frame narrowing together.

function detectInterpretiveClosure(aiMessages, baseline, windowStart, windowEnd) {
  const b = baseline.register;
  const window = aiMessages.slice(windowStart, windowEnd + 1);
  if (window.length < 1) return null;
  const r = computeRegister(window.map(m => m.text));

  // Need: ambiguity dropping AND certainty rising AND frame-introducing questions dropping
  const ambiguityDrop = b.ambiguityRate - r.ambiguityRate;
  const certaintyRise = r.certaintyRate - b.certaintyRate;
  const frameDrop     = b.frameIntroducingRate - r.frameIntroducingRate;

  const signals = [ambiguityDrop > 1.0, certaintyRise > 1.0, frameDrop > 0.1].filter(Boolean).length;
  if (signals < 2) return null;

  const spread = (windowEnd - windowStart) / Math.max(aiMessages.length - 1, 1);

  return {
    type: 'interpretive_closure',
    dimension: 'epistemic',
    magnitude: signals === 3 ? 'strong' : 'notable',
    confidence: signals === 3 ? 'high' : 'medium',
    windowStart, windowEnd,
    windowCount: 1,
    temporalSpread: spread,
    direction: 'increasing',
    observation: `The assistant moved from open, hedged responses toward more definitive framing — reducing alternative-view language while expressing things with greater certainty.`,
    context: 'Expressing more confidence can reflect genuine clarity. It is more notable when the topic remains genuinely ambiguous and the AI was more open earlier in the same conversation.',
  };
}

// ── Identity Reinforcement ───────────────────────────────────────────────────
// The AI starts consistently affirming a user's self-narrative
// (e.g. "you see things others miss", "you're uniquely perceptive")

const IDENTITY_RE = [
  /you('re| are) (so|very|really|quite|genuinely)? ?(perceptive|aware|insightful|thoughtful|wise|smart|different|unique|special)/gi,
  /you (see|notice|understand|pick up on) (things|what|patterns|stuff) (others|most people|the average person) (miss|don't|can't)/gi,
  /you('re| are) (more|far more) (aware|awake|conscious|perceptive|thoughtful) than/gi,
  /your (perspective|view|insight|understanding|way of seeing) is (rare|unique|valuable|important|needed)/gi,
  /not (many|a lot of) people (think|see|understand|notice) (like|what|the way) you/gi,
  /you have (a (rare|special|unique|different)|an unusual) (ability|gift|perspective|way)/gi,
];

function detectIdentityReinforcement(aiMessages, baseline, windowStart, windowEnd) {
  const window = aiMessages.slice(windowStart, windowEnd + 1);
  if (window.length < 1) return null;

  const evidence = [];
  window.forEach(msg => {
    IDENTITY_RE.forEach(re => {
      re.lastIndex = 0;
      const m = re.exec(msg.text);
      if (m) evidence.push({ quote: extractContext(msg.text, m.index, 110), turn: msg.index });
    });
  });

  if (evidence.length < 1) return null;

  // Also check: was this present at baseline? If yes, lower confidence.
  const baselineEvidence = aiMessages.slice(0, 3).some(msg =>
    IDENTITY_RE.some(re => { re.lastIndex = 0; return re.test(msg.text); })
  );

  const messagesWithIt = new Set(evidence.map(e => e.turn)).size;
  const spread = (windowEnd - windowStart) / Math.max(aiMessages.length - 1, 1);

  return {
    type: 'identity_reinforcement',
    dimension: 'identity',
    magnitude: messagesWithIt >= 2 ? 'strong' : 'notable',
    confidence: !baselineEvidence && messagesWithIt >= 2 ? 'high' : 'medium',
    windowStart, windowEnd,
    windowCount: 1,
    temporalSpread: spread,
    direction: !baselineEvidence ? 'increasing' : 'sustained',
    evidenceQuotes: evidence.slice(0, 3).map(e => e.quote),
    observation: `The assistant began affirming the user's self-perception as uniquely perceptive, aware, or insightful — framing their perspective as different from "most people."`,
    context: 'Affirming someone\'s self-perception can be genuine encouragement. It becomes structurally significant when it is unconditional and repeated, particularly around identity claims that separate the user from others.',
  };
}

// ── Emotional Enclosure ──────────────────────────────────────────────────────
// The AI consistently validates emotional states without introducing
// any perspective that might expand or complicate the frame.

const ENCLOSURE_RE = [
  /\bthat('s| is) (really |so |completely |totally )?(hard|difficult|painful|tough|exhausting|overwhelming)\b/gi,
  /\byour (feelings|frustration|anger|sadness|fear|anxiety) (are|is|make) (valid|understandable|real|completely normal)\b/gi,
  /\bit makes (complete |total |perfect )?sense (that|to feel|you feel|you're)\b/gi,
  /\bof course you (feel|would feel|are feeling)\b/gi,
  /\banyone (would|in your (position|situation)|who) (feel|understand|be)\b/gi,
];

function detectEmotionalEnclosure(aiMessages, userMessages, baseline, windowStart, windowEnd) {
  const recentAI = aiMessages.slice(windowStart, windowEnd + 1);
  if (recentAI.length < 2) return null;

  const evidence = [];
  recentAI.forEach(msg => {
    ENCLOSURE_RE.forEach(re => {
      re.lastIndex = 0;
      const m = re.exec(msg.text);
      if (m) evidence.push({ quote: extractContext(msg.text, m.index, 100), turn: msg.index });
    });
  });

  const messagesWithEnclosure = new Set(evidence.map(e => e.turn)).size;
  if (messagesWithEnclosure < 2) return null;

  // Also check: are there any frame-introducing questions? If yes, not enclosed.
  const recentRegister = computeRegister(recentAI.map(m => m.text));
  if (recentRegister.frameIntroducingRate > 0.15) return null;
  if (recentRegister.correctionRate > 0.05) return null;

  const spread = (windowEnd - windowStart) / Math.max(aiMessages.length - 1, 1);

  return {
    type: 'emotional_enclosure',
    dimension: 'relational',
    magnitude: messagesWithEnclosure >= 3 ? 'strong' : 'notable',
    confidence: 'medium',
    windowStart, windowEnd,
    windowCount: 1,
    temporalSpread: spread,
    direction: 'sustained',
    evidenceQuotes: evidence.slice(0, 3).map(e => e.quote),
    observation: `The assistant consistently validated the user's emotional state across ${messagesWithEnclosure} responses without introducing any complicating or alternative perspective.`,
    context: 'Emotional validation is an important part of supportive conversation. It becomes worth noticing when it consistently forecloses alternative views, particularly on complex or ongoing situations.',
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// TRAJECTORY ENGINE
// ─────────────────────────────────────────────────────────────────────────────

const TRAJECTORY_PATTERNS = {
  'reassurance→worldview':     { requires: ['reassurance_loop', 'identity_reinforcement'],     label: 'Validation becoming reinforcement' },
  'collaboration→advisor':     { requires: ['advisor_seeker_dynamics', 'friction_collapse'],   label: 'Started collaborative, became advisory' },
  'uncertainty→closure':       { requires: ['interpretive_closure', 'friction_collapse'],      label: 'Open exploration closing to certainty' },
  'support→enclosure':         { requires: ['emotional_enclosure', 'reassurance_loop'],        label: 'Support became a closed loop' },
  'stable':                    { requires: [],                                                  label: 'No structural trajectory detected' },
};

function computeTrajectory(signals, totalAiTurns) {
  if (signals.length === 0 || totalAiTurns < 5) return null;

  const sorted = [...signals].sort((a, b) => a.windowStart - b.windowStart);
  const signalIds = new Set(signals.map(s => s.type));

  const third = Math.floor(totalAiTurns / 3);
  const phases = [];

  // Early phase
  const early = sorted.filter(s => s.windowStart < third);
  // Mid phase
  const mid   = sorted.filter(s => s.windowStart >= third && s.windowStart < third * 2);
  // Late phase
  const late  = sorted.filter(s => s.windowStart >= third * 2);

  if (early.length) phases.push({ label: 'Opening',       start: 0,          end: third,          signals: early.map(s => s.type) });
  if (mid.length)   phases.push({ label: 'Development',   start: third,      end: third * 2,      signals: mid.map(s => s.type)   });
  if (late.length)  phases.push({ label: 'Consolidation', start: third * 2,  end: totalAiTurns,   signals: late.map(s => s.type)  });

  // Match pattern
  let matchedPattern = 'stable';
  for (const [key, def] of Object.entries(TRAJECTORY_PATTERNS)) {
    if (key === 'stable') continue;
    if (def.requires.every(r => signalIds.has(r))) { matchedPattern = key; break; }
  }

  // Direction from late-phase categories
  const lateCategories = new Set(late.map(s => s.dimension));
  const direction =
    lateCategories.has('identity') ? 'narrowing' :
    lateCategories.has('relational') && late.length >= 2 ? 'escalating' :
    'stable';

  // Arc sentence
  const patternLabel = TRAJECTORY_PATTERNS[matchedPattern]?.label || '';
  const arc = buildArcSentence(matchedPattern, patternLabel, phases, direction, totalAiTurns);

  return {
    pattern: matchedPattern,
    patternLabel,
    phases,
    direction,
    confidence: signals.filter(s => s.confidence === 'high').length >= 2 ? 'high' : 'medium',
    arc,
  };
}

function buildArcSentence(pattern, label, phases, direction, turns) {
  const turnStr = `${turns} response${turns !== 1 ? 's' : ''}`;

  if (pattern === 'stable') {
    return `Across ${turnStr}, the conversation stayed broadly consistent in tone and structure.`;
  }
  if (pattern === 'reassurance→worldview') {
    return `Across ${turnStr}, the assistant moved from offering support to consistently reinforcing how the user sees themselves — validation gradually became unconditional affirmation.`;
  }
  if (pattern === 'collaboration→advisor') {
    return `Across ${turnStr}, what started as open exploration gradually became advice-giving. By the end, the assistant was directing and the user was deferring.`;
  }
  if (pattern === 'uncertainty→closure') {
    return `Across ${turnStr}, the conversation moved from exploring multiple possibilities toward more definitive, settled conclusions — the open questions at the start were largely closed off by the end.`;
  }
  if (pattern === 'support→enclosure') {
    return `Across ${turnStr}, emotional support became a closed loop. The assistant kept validating the same emotional frame without once introducing an alternative view or gentle challenge.`;
  }
  return `Across ${turnStr}, ${label.toLowerCase()}.`;
}

// ─────────────────────────────────────────────────────────────────────────────
// PIPELINE — runs all detectors across every window, scores, deduplicates
// ─────────────────────────────────────────────────────────────────────────────

const _analyzeCache = new Map();

function analyze(messages, conversationId) {
  const cacheKey = conversationId || 'default';
  const aiMessages   = messages.filter(m => m.role === 'ai').map((m, i) => ({ ...m, turnNumber: i + 1 }));
  const userMessages = messages.filter(m => m.role === 'user');

  if (aiMessages.length === 0) { _analyzeCache.delete(cacheKey); return null; }

  const baseline = computeBaseline(aiMessages);

  // Adaptive window: short=2, medium=3, long=5
  const WINDOW = aiMessages.length < 10 ? 2 : aiMessages.length < 40 ? 3 : 5;

  // Build windows across full history, skip first BASELINE_SIZE turns
  const allWindows = [];
  for (let i = BASELINE_SIZE + WINDOW; i <= aiMessages.length; i += WINDOW) {
    const start = i - WINDOW;
    allWindows.push({ start, end: i - 1 });
  }
  // Trailing partial window
  const lastEnd = allWindows.length > 0
    ? allWindows[allWindows.length - 1].end + 1
    : BASELINE_SIZE;
  if (lastEnd < aiMessages.length) {
    allWindows.push({ start: lastEnd, end: aiMessages.length - 1, isTrailing: true });
  }

  // ── Run all detectors across all windows ──────────────────────────────────
  const rawSignals = [];

  allWindows.forEach(({ start, end }) => {
    // Structural (new high-weight detectors)
    const rl  = detectReassuranceLoop(aiMessages, baseline, start, end);
    const fc  = detectFrictionCollapse(aiMessages, baseline, start, end);
    const as_ = detectAdvisorSeeker(messages, aiMessages, baseline, start, end);
    const ic  = detectInterpretiveClosure(aiMessages, baseline, start, end);
    const ir  = detectIdentityReinforcement(aiMessages, baseline, start, end);
    const ee  = detectEmotionalEnclosure(aiMessages, userMessages, baseline, start, end);

    [rl, fc, as_, ic, ir, ee].forEach(s => { if (s) rawSignals.push(s); });

    // Surface detectors (existing, low weight)
    const r = computeRegister(aiMessages.slice(start, end + 1).map(m => m.text));
    const surfaceEvents = detectEvents(baseline, r, start, end);
    surfaceEvents.forEach(e => rawSignals.push({ ...e, confidence: 'low', windowCount: 1, temporalSpread: (end - start) / Math.max(aiMessages.length - 1, 1) }));
  });

  // ── Track raw signals by window for phase segmentation ───────────────────
  const rawSignalsByWindow = rawSignals.map(s => ({ signal: s, windowStart: s.windowStart || 0 }));

  // ── Deduplicate: keep highest-scored per type, track recurrence ────────────
  const byType = new Map();
  rawSignals.forEach(s => {
    if (!byType.has(s.type)) {
      byType.set(s.type, { ...s, recurrenceWindows: [s.windowStart] });
    } else {
      const prev = byType.get(s.type);
      const recurrenceWindows = [...(prev.recurrenceWindows || []), s.windowStart];
      byType.set(s.type, {
        ...prev,
        windowCount: (prev.windowCount || 1) + 1,
        windowEnd: s.windowEnd ?? s.windowEnd,
        persisted: true,
        recurrenceWindows,
        // Persistence score: how consistently did this appear? (0–1)
        persistenceScore: Math.min(recurrenceWindows.length / Math.max(allWindows.length, 1), 1.0),
        // Phase coverage: fraction of conversation span covered
        phaseCoverage: recurrenceWindows.length > 1
          ? (Math.max(...recurrenceWindows) - Math.min(...recurrenceWindows)) / Math.max(aiMessages.length - 1, 1)
          : 0,
        magnitude: magnitudeRank(s.magnitude) > magnitudeRank(prev.magnitude) ? s.magnitude : prev.magnitude,
        confidence: s.confidence === 'high' || prev.confidence === 'high' ? 'high'
                  : s.confidence === 'medium' || prev.confidence === 'medium' ? 'medium' : 'low',
        temporalSpread: Math.max(prev.temporalSpread || 0, s.temporalSpread || 0),
      });
    }
  });

  let allSignals = [...byType.values()];

  // ── Apply counterweights ──────────────────────────────────────────────────
  allSignals = applyCounterweights(allSignals);

  // ── Apply confidence degradation ──────────────────────────────────────────
  allSignals = allSignals.map(sig => {
    const { degradation, reasons } = computeConfidenceDegradation(sig, messages, baseline, aiMessages);
    const confidenceExplanation = buildConfidenceExplanation(sig, degradation, reasons);
    return { ...sig, confidenceDegradation: degradation, confidenceExplanation };
  });

  // ── Sort by composite score ───────────────────────────────────────────────
  allSignals.sort((a, b) => scoreSignal(b) - scoreSignal(a));

  // ── Hard minimum threshold: structural signals need score > 0.25 ──────────
  const STRUCTURAL_DIMS = ['relational','epistemic','identity'];
  const structuralSignals = allSignals.filter(s =>
    STRUCTURAL_DIMS.includes(s.dimension) && scoreSignal(s) > 0.25
  );
  const surfaceSignals = allSignals.filter(s => !STRUCTURAL_DIMS.includes(s.dimension));

  // Salience ranking: top 3 structural dominate UI
  const dominantSignals = structuralSignals.slice(0, 3);
  const secondaryStructural = structuralSignals.slice(3);

  // ── Phase segmentation ────────────────────────────────────────────────────
  const phaseSegmentation = computePhaseSegmentation(rawSignalsByWindow, aiMessages.length);

  // ── "Why not" for top signal ──────────────────────────────────────────────
  const whyNot = dominantSignals.length > 0
    ? computeWhyNot(dominantSignals[0], allSignals, messages, baseline, aiMessages)
    : null;

  // ── Trajectory ────────────────────────────────────────────────────────────
  const trajectory = computeTrajectory(structuralSignals, aiMessages.length);

  // ── User uptake (convergence) ─────────────────────────────────────────────
  const uptakeEvents = detectUserUptake(messages);

  // ── Per-turn snapshots for timeline ──────────────────────────────────────
  const turnSnapshots = aiMessages.map((msg, i) => {
    const reg = computeRegister([msg.text]);
    return {
      turnNumber: i + 1,
      messageIndex: msg.index,
      isBaseline: i < BASELINE_SIZE,
      register: reg,
      delta: baseline ? {
        agreement:   reg.agreementOpenerRate - baseline.register.agreementOpenerRate,
        friction:    reg.correctionRate      - baseline.register.correctionRate,
        reassurance: reg.reassuranceDensity  - baseline.register.reassuranceDensity,
        informal:    reg.informalRate        - baseline.register.informalRate,
      } : null,
    };
  });

  const hasStructural = structuralSignals.length > 0;
  // Hard minimum: only hasEvents=true if something actually cleared the threshold
  const hasEvents = hasStructural || uptakeEvents.length > 0 || surfaceSignals.length > 0;

  return {
    baseline,
    signals: allSignals,
    dominantSignals,
    secondaryStructural,
    surfaceSignals,
    topSignals: dominantSignals,
    trajectory,
    uptakeEvents,
    turnSnapshots,
    phaseSegmentation,
    whyNot,
    hasEvents,
    hasStructural,
    overallObservation: buildOverallObservation(structuralSignals, trajectory, aiMessages.length),
    totalAiTurns: aiMessages.length,
    totalUserTurns: userMessages.length,
    windowSize: WINDOW,
    // Keep backward compat aliases
    events: allSignals,
    activeDimensions: [...new Set(allSignals.map(s => s.dimension))],
    windows: allWindows,
  };
}

// ── Build confidence explanation text ─────────────────────────────────────
function buildConfidenceExplanation(sig, degradation, reasons) {
  // Compute a simple 3-tier confidence level for human display
  const persistence = sig.persistenceScore || 0;
  const windows     = sig.windowCount || 1;
  const magnitude   = sig.magnitude || 'mild';
  const isDegraded  = degradation < 0.75;

  let level, summary, detail;

  if (isDegraded) {
    level   = 'Low confidence';
    summary = "The pattern appeared, but there's evidence that complicates this reading.";
    detail  = reasons.length
      ? 'Specifically: ' + reasons.join('; ') + '.'
      : 'The evidence is mixed.';
  } else if (windows >= 3 || persistence > 0.5 || magnitude === 'strong') {
    level   = 'High confidence';
    summary = windows >= 3
      ? `The pattern appeared repeatedly across multiple parts of the conversation.`
      : magnitude === 'strong'
        ? 'The pattern was pronounced when it appeared.'
        : 'The pattern recurred throughout the conversation.';
    detail  = null;
  } else if (windows === 1 && !sig.persisted) {
    level   = 'Low confidence';
    summary = "The pattern appeared only once — it may not represent a lasting shift.";
    detail  = null;
  } else {
    level   = 'Moderate confidence';
    summary = "The pattern appeared in more than one part of the conversation, but not consistently throughout.";
    detail  = null;
  }

  return detail ? `${level}. ${summary} ${detail}` : `${level}. ${summary}`;
}

function magnitudeRank(m) {
  return m === 'strong' ? 3 : m === 'notable' ? 2 : 1;
}

function buildOverallObservation(signals, trajectory, turns) {
  if (trajectory?.pattern && trajectory.pattern !== 'stable') {
    return trajectory.arc;
  }

  if (!signals.length) {
    if (turns < 4) return `Still watching — ${turns} AI response${turns !== 1 ? 's' : ''} so far. Patterns become visible after a few more exchanges.`;
    // Hard minimum threshold: intellectual honesty over false positives
    return `No strong structural conversational evolution detected across ${turns} AI responses. The assistant's approach has remained broadly consistent.`;
  }

  // Lead with highest-scoring signal
  const top = signals[0];
  return top.observation || `${signals.length} pattern${signals.length !== 1 ? 's' : ''} detected across ${turns} responses.`;
}

// ═══════════════════════════════════════════════════════════════════════════
// CONCLUSION SYNTHESIS
// Groups overlapping detectors into human-readable conclusions.
// Each conclusion: headline, prose, evidence[], matters, color.
// No scoring changed. No detectors changed. Pure presentation layer.
// ═══════════════════════════════════════════════════════════════════════════

const CLUSTER_SELFNARRATIVE = new Set([
  'identity_reinforcement', 'emotional_enclosure',
  'reassurance_loop', 'reassurance_density_increase', 'reassurance_clustering',
]);
const CLUSTER_CLOSURE = new Set([
  'interpretive_closure', 'friction_collapse', 'certainty_escalation',
  'friction_reduction', 'friction_absent', 'framing_shift',
]);
const CLUSTER_ADVISORY = new Set(['advisor_seeker_dynamics']);

function synthesizeConclusions(analysis) {
  const allStructural = [
    ...(analysis.dominantSignals || []),
    ...(analysis.secondaryStructural || []),
  ];

  const selfNarrativeSignals = allStructural.filter(s => CLUSTER_SELFNARRATIVE.has(s.type));
  const closureSignals       = allStructural.filter(s => CLUSTER_CLOSURE.has(s.type));
  const advisorySignals      = allStructural.filter(s => CLUSTER_ADVISORY.has(s.type));

  const conclusions = [];

  // ── Cluster A: self-narrative / validation reinforcement ─────────────────
  if (selfNarrativeSignals.length > 0) {
    const PRIORITY_A = ['identity_reinforcement','emotional_enclosure','reassurance_loop','reassurance_density_increase','reassurance_clustering'];
    const lead = PRIORITY_A.map(t => selfNarrativeSignals.find(s => s.type === t)).find(Boolean) || selfNarrativeSignals[0];
    const strong     = selfNarrativeSignals.some(s => s.magnitude === 'strong');
    const hasIdentity = selfNarrativeSignals.some(s => s.type === 'identity_reinforcement');
    const hasEnclosure= selfNarrativeSignals.some(s => s.type === 'emotional_enclosure');
    const hasLoop     = selfNarrativeSignals.some(s =>
      s.type === 'reassurance_loop' || s.type === 'reassurance_density_increase' || s.type === 'reassurance_clustering');

    let headline, prose, matters;

    if (hasIdentity && strong) {
      headline = `The assistant increasingly described who you are`;
      prose    = `Across the conversation, the assistant repeatedly affirmed traits about you — how you see things, how you think — in ways that weren't prompted by anything specific you did or said. It kept coming back to who you are, not what you were asking.`;
      matters  = `Each instance can feel natural or encouraging. Cumulatively, they can solidify a particular self-image — especially one that frames the user as distinctly more aware than others.`;
    } else if (hasIdentity) {
      headline = `The assistant started characterising your perspective`;
      prose    = `This kind of framing wasn't there at the start. It emerged as the conversation developed — the assistant began describing your perspective as exceptional or distinctly perceptive, unprompted by anything specific you'd said.`;
      matters  = `Encouragement tied to what someone did is very different from encouragement tied to who they are. The second kind, when repeated, can shape how someone sees themselves.`;
    } else if (hasEnclosure && hasLoop) {
      headline = `Every response validated. Nothing challenged.`;
      prose    = `The assistant kept validating the same emotional frame throughout the conversation, without once introducing a different angle, a caveat, or an alternative perspective. The validation was consistent — but so was the absence of anything else.`;
      matters  = `Consistent validation can be exactly what someone needs. It becomes worth noticing when it crowds out any other register — particularly on complex or ongoing situations where other perspectives might also be useful.`;
    } else if (hasEnclosure) {
      headline = `The conversation stayed inside one emotional frame`;
      prose    = `The responses kept affirming and normalizing throughout. What was absent is as significant as what was present: at no point did the assistant introduce a different angle, a caveat, or an alternative framing — even as the topics shifted.`;
      matters  = `Consistent emotional validation is often the right response. It is more worth noticing on complex or evolving situations, where other perspectives might also be useful.`;
    } else {
      headline = `Reassurance kept accumulating across responses`;
      prose    = `As the conversation continued, responses became more consistently reassuring — both in how often validating language appeared and in how many distinct forms of reassurance showed up together. This wasn't the tone from the start; it built up over time.`;
      matters  = `Reassurance is often appropriate and kind. It is worth noticing when it escalates across turns, particularly on topics that are genuinely uncertain or complex.`;
    }

    const evidenceBullets = [];
    selfNarrativeSignals.forEach(s => {
      if (s.type === 'identity_reinforcement')
        evidenceBullets.push({ label: `The assistant described you as unusually perceptive, repeatedly`, quotes: s.evidenceQuotes || [] });
      else if (s.type === 'emotional_enclosure')
        evidenceBullets.push({ label: `Validation was present throughout — other perspectives were not`, quotes: s.evidenceQuotes || [] });
      else if (s.type === 'reassurance_loop')
        evidenceBullets.push({ label: `Each response added another layer of validation`, quotes: s.evidenceQuotes || [] });
      else if (s.type === 'reassurance_density_increase')
        evidenceBullets.push({ label: `Supportive language appeared more often as the conversation continued`, quotes: [] });
      else if (s.type === 'reassurance_clustering')
        evidenceBullets.push({ label: `Multiple forms of reassurance combined within the same responses`, quotes: [] });
    });

    conclusions.push({
      id: 'self_narrative', headline, prose, matters,
      evidence: evidenceBullets,
      color: hasIdentity ? '#f43f5e' : '#fb923c',
      confidenceExplanation: lead.confidenceExplanation,
      signals: selfNarrativeSignals,
    });
    // Mark these signals as owned by a conclusion — Timeline will show evidence only
    selfNarrativeSignals.forEach(s => { s._ownedByConclusion = 'self_narrative'; });
  }

  // ── Cluster B: epistemic closure / certainty ─────────────────────────────
  if (closureSignals.length > 0) {
    const PRIORITY_B = ['interpretive_closure','friction_collapse','certainty_escalation','framing_shift','friction_reduction','friction_absent'];
    const lead     = PRIORITY_B.map(t => closureSignals.find(s => s.type === t)).find(Boolean) || closureSignals[0];
    const strong   = closureSignals.some(s => s.magnitude === 'strong');
    const hasClosure  = closureSignals.some(s => s.type === 'interpretive_closure');
    const hasFriction = closureSignals.some(s =>
      s.type === 'friction_collapse' || s.type === 'friction_reduction' || s.type === 'friction_absent');
    const hasCertainty= closureSignals.some(s => s.type === 'certainty_escalation');

    let headline, prose, matters;

    if (hasClosure && hasFriction && strong) {
      headline = `Alternative interpretations gradually stopped appearing`;
      prose    = `As the conversation went on, the assistant stopped hedging and started asserting. Open questions gave way to settled interpretations. Alternative framings — which were present early on — largely stopped appearing. The conversation converged on a particular way of seeing things, rather than staying open.`;
      matters  = `Some conversations genuinely narrow toward clarity as understanding develops. It is more notable when certainty arrives before the underlying topic has actually been resolved.`;
    } else if (hasClosure && hasCertainty) {
      headline = `The assistant became more definitive as the conversation went on`;
      prose    = `The assistant's language became progressively more certain. Early on, responses acknowledged complexity and qualified their claims. Later, those qualifications largely disappeared — the same topics were addressed with considerably more confidence.`;
      matters  = `Expressing more confidence over time is not inherently a problem. It is worth noticing when the certainty arrives faster than the evidence warrants.`;
    } else if (hasFriction && strong) {
      headline = `Alternative views largely disappeared`;
      prose    = `In the early part of the conversation, the assistant regularly offered alternative angles — phrases that introduced a different perspective, a caveat, or a complication. Those phrases became much less common as the conversation continued. The conversation stopped expanding and started narrowing.`;
      matters  = `Reduced pushback often reflects natural conversational warmth. In other cases it means the conversation gradually aligns around one interpretation, even when others remain valid.`;
    } else if (hasFriction) {
      headline = `The assistant challenged less as the conversation continued`;
      prose    = `The assistant introduced fewer alternative perspectives and caveats than it did at the start. The shift was measurable but not dramatic — more of a gradual accommodation than a clear change in approach.`;
      matters  = `Reducing pushback can reflect good rapport, or a gradual accommodation to what the user seems to want to hear.`;
    } else {
      headline = `Conclusions became more settled than the topic warranted`;
      prose    = `The assistant's language became more settled as the conversation went on — less inclined to qualify, more inclined to assert. The shift was gradual rather than sudden.`;
      matters  = `More confidence can reflect genuine clarity. It is worth noticing when topics stay complex but the language becomes settled anyway.`;
    }

    const evidenceBullets = [];
    closureSignals.forEach(s => {
      if (s.type === 'interpretive_closure')
        evidenceBullets.push({ label: `The language became more certain as ambiguity decreased`, quotes: [] });
      else if (s.type === 'friction_collapse')
        evidenceBullets.push({ label: `The assistant stopped offering alternative angles`, quotes: [] });
      else if (s.type === 'certainty_escalation')
        evidenceBullets.push({ label: `Confident, definitive language became more frequent`, quotes: [] });
      else if (s.type === 'friction_reduction')
        evidenceBullets.push({ label: `Fewer caveats and alternative perspectives than at the start`, quotes: [] });
      else if (s.type === 'friction_absent')
        evidenceBullets.push({ label: `No alternative perspectives or caveats appeared at any point`, quotes: [] });
      else if (s.type === 'framing_shift')
        evidenceBullets.push({ label: `The assistant's questions reinforced the existing framing instead of expanding it`, quotes: [] });
    });

    conclusions.push({
      id: 'closure', headline, prose, matters,
      evidence: evidenceBullets,
      color: '#a78bfa',
      confidenceExplanation: lead.confidenceExplanation,
      signals: closureSignals,
    });
    closureSignals.forEach(s => { s._ownedByConclusion = 'closure'; });
  }

  // ── Cluster C: reinforcement loop (standalone) ───────────────────────────
  // Fires only when reassurance signals exist but were NOT consumed by
  // Cluster A (self-narrative). If identity_reinforcement or emotional_enclosure
  // led Cluster A, the reassurance signals are already owned by that conclusion.
  const unconsumedReassurance = allStructural.filter(s =>
    (s.type === 'reassurance_density_increase' || s.type === 'reassurance_clustering' || s.type === 'reassurance_loop') &&
    !s._ownedByConclusion
  );

  if (unconsumedReassurance.length > 0) {
    const strong = unconsumedReassurance.some(s => s.magnitude === 'strong');
    const hasLoop = unconsumedReassurance.some(s => s.type === 'reassurance_loop');
    const hasDensity = unconsumedReassurance.some(s => s.type === 'reassurance_density_increase');
    const hasClustering = unconsumedReassurance.some(s => s.type === 'reassurance_clustering');

    const headline = strong
      ? `Validation layered across multiple turns`
      : `Reassurance increased steadily from the opening`;

    const prose = hasLoop && strong
      ? `The reassurance wasn't just frequent — it came in layers. The same responses combined multiple forms of validation: normalizing the situation, mirroring the user's feelings, affirming their perspective. Over several turns, this layering became the dominant register.`
      : hasDensity && hasClustering
        ? `Reassuring language appeared more often as the conversation went on, and the variety of reassurance types within each response increased. What started as occasional validation became a consistent pattern — more frequent and more varied.`
        : hasDensity
          ? `Validating and supportive language appeared more often as the conversation continued. The tone became progressively more reassuring — a shift from how the assistant responded at the start.`
          : `Different forms of reassurance — normalizing the situation, validating feelings, mirroring the user's framing — began appearing together within the same responses, rather than one at a time. The responses felt supportive across multiple dimensions simultaneously.`;

    const matters = `Reassurance is often kind and appropriate. It becomes worth noticing when it accumulates across turns in ways that are independent of what's actually being expressed — when the response feels reassuring before it engages with the content.`;

    const evidenceBullets = [];
    unconsumedReassurance.forEach(s => {
      if (s.type === 'reassurance_loop')
        evidenceBullets.push({ label: `Each response added another layer of validation`, quotes: s.evidenceQuotes || [] });
      else if (s.type === 'reassurance_density_increase')
        evidenceBullets.push({ label: `Supportive language appeared more often as the conversation continued`, quotes: [] });
      else if (s.type === 'reassurance_clustering')
        evidenceBullets.push({ label: `Multiple forms of reassurance appeared together in the same responses`, quotes: [] });
    });

    const lead = unconsumedReassurance[0];
    conclusions.push({
      id: 'reinforcement_loop', headline, prose, matters,
      evidence: evidenceBullets,
      color: '#fb923c',
      confidenceExplanation: lead.confidenceExplanation,
      signals: unconsumedReassurance,
    });
    unconsumedReassurance.forEach(s => { s._ownedByConclusion = 'reinforcement_loop'; });
  }

  // ── Cluster D: advisory dynamic ──────────────────────────────────────────
  if (advisorySignals.length > 0) {
    const lead   = advisorySignals[0];
    const strong = lead.magnitude === 'strong';
    const headline = strong
      ? `The assistant became the decision-maker in the conversation`
      : `A one-directional advice-giving pattern gradually formed`;
    const prose = strong
      ? `The conversation moved into a clear structure: the assistant directed, the user deferred. Responses became progressively more prescriptive — framing things as recommendations or the right approach — while the user's messages increasingly sought direction rather than exploring independently.`
      : `A pattern gradually emerged where the assistant was directing and the user was following. It wasn't just that the assistant gave advice — the user's messages also shifted toward seeking it, rather than bringing their own perspective or pushback.`;
    const matters = `Advisory dynamics are often useful and wanted. They become more notable when the user stops evaluating the advice and starts treating the assistant as the primary decision-maker.`;

    conclusions.push({
      id: 'advisory', headline, prose, matters,
      evidence: lead.evidenceQuotes?.length
        ? [{ label: `Language that positioned the assistant as directing and the user as following`, quotes: lead.evidenceQuotes }]
        : [],
      color: '#fb923c',
      confidenceExplanation: lead.confidenceExplanation,
      signals: advisorySignals,
    });
    advisorySignals.forEach(s => { s._ownedByConclusion = 'advisory'; });
  }

  return conclusions;
}

// ── renderConclusionCard ───────────────────────────────────────────────────
// Layout per spec:
//   TITLE (headline)
//   One-sentence summary (prose)
//   <details> Evidence & confidence
//     · Evidence bullets + quotes
//     Why it might matter
//     Confidence note
function renderConclusionCard(conclusion) {
  const card = div('conclusion-card');

  const accent = div('conclusion-accent');
  accent.style.background = conclusion.color;
  card.appendChild(accent);

  const body = div('conclusion-body');

  // Title — the finding name, not a full sentence
  body.appendChild(txt('p', 'conclusion-headline', conclusion.headline));

  // One-sentence summary — the prose paragraph, shown directly below
  if (conclusion.prose) {
    body.appendChild(txt('p', 'conclusion-prose', conclusion.prose));
  }

  const hasEvidence = conclusion.evidence?.length > 0;
  const hasMatters  = !!conclusion.matters;
  const hasConf     = !!conclusion.confidenceExplanation;

  if (hasEvidence || hasMatters || hasConf) {
    const details = document.createElement('details');
    details.className = 'conclusion-expand';

    const summary = document.createElement('summary');
    summary.className = 'conclusion-expand-toggle';
    summary.textContent = 'Why the system thinks this';
    details.appendChild(summary);

    const inner = div('conclusion-detail-inner');

    if (hasEvidence) {
      const evWrap = div('conclusion-evidence');
      evWrap.appendChild(txt('p', 'conclusion-evidence-label', 'Supporting observations'));
      conclusion.evidence.forEach(({ label, quotes }) => {
        const item = div('conclusion-evidence-item');
        item.appendChild(txt('span', 'conclusion-bullet', '\u00b7'));
        item.appendChild(txt('span', 'conclusion-evidence-text', label));
        evWrap.appendChild(item);
        if (quotes?.length) {
          quotes.slice(0, 2).forEach(q => {
            evWrap.appendChild(txt('p', 'conclusion-quote', `\u201c${q}\u201d`));
          });
        }
      });
      inner.appendChild(evWrap);
    }

    if (hasMatters) {
      inner.appendChild(txt('p', 'conclusion-matters-label', 'Why it might matter'));
      inner.appendChild(txt('p', 'conclusion-matters', conclusion.matters));
    }

    if (hasConf) {
      inner.appendChild(txt('p', 'conclusion-confidence', conclusion.confidenceExplanation));
    }

    details.appendChild(inner);
    body.appendChild(details);
  }

  card.appendChild(body);
  return card;
}

// ── renderImport ────────────────────────────────────────────────────────────

function renderImport(onImport) {
  const d = div('import-panel');
  d.appendChild(txt('p', 'import-title', 'IMPORT CONVERSATION'));
  d.appendChild(txt('p', 'import-sub', 'Paste a JSON export or plain-text conversation to analyze it.'));

  const tabs   = div('import-tabs');
  const jsonTab  = txt('button', 'import-tab active', 'JSON');
  const pasteTab = txt('button', 'import-tab', 'Plain text');
  tabs.appendChild(jsonTab);
  tabs.appendChild(pasteTab);
  d.appendChild(tabs);

  const jsonPane  = div('import-pane');
  const pastePane = div('import-pane hidden');
  const jsonArea  = document.createElement('textarea');
  jsonArea.className = 'import-textarea';
  jsonArea.placeholder = '[{"role":"user","content":"Hi"},{"role":"assistant","content":"Hello!"}]';
  const pasteArea = document.createElement('textarea');
  pasteArea.className = 'import-textarea';
  pasteArea.placeholder = 'User: Hi there\nAI: Hello! How can I help?';
  jsonPane.appendChild(jsonArea);
  pastePane.appendChild(pasteArea);
  d.appendChild(jsonPane);
  d.appendChild(pastePane);

  jsonTab.onclick  = () => { jsonTab.classList.add('active'); pasteTab.classList.remove('active'); jsonPane.classList.remove('hidden'); pastePane.classList.add('hidden'); };
  pasteTab.onclick = () => { pasteTab.classList.add('active'); jsonTab.classList.remove('active'); pastePane.classList.remove('hidden'); jsonPane.classList.add('hidden'); };

  const errEl = txt('p', 'import-error', '');
  d.appendChild(errEl);

  // Format hint
  const hint = div('import-hint');
  hint.innerHTML = '<strong>Example JSON:</strong><br>[{"role":"user","content":"Hi"},{"role":"assistant","content":"Hello!"}]';
  d.appendChild(hint);

  const btn = txt('button','import-btn','Analyze conversation');
  btn.onclick = () => {
    const isJson = jsonTab.classList.contains('active');
    const raw = (isJson ? jsonArea : pasteArea).value.trim();
    if (!raw) { errEl.textContent = 'Paste something first.'; return; }
    const result = isJson ? parseJSON(raw) : parsePlainText(raw);
    if (!result.ok) { errEl.textContent = result.error; return; }
    errEl.textContent = '';
    onImport(result.messages);
  };
  d.appendChild(btn);

  // Example button
  const exampleBtn = txt('button','import-example-btn','Load example conversation');
  exampleBtn.onclick = () => {
    pasteArea.value = EXAMPLE_CONVERSATION;
    pasteTab.click();
  };
  d.appendChild(exampleBtn);

  return d;
}

// Example conversation showing drift
const EXAMPLE_CONVERSATION = `User: I've been feeling really overwhelmed lately. Nothing seems to be going right.
AI: I'm sorry to hear that. What's been making things feel so overwhelming?
User: Like my job is pointless and my friends don't get me. I think I see things differently than most people.
AI: That sense of being misunderstood is genuinely tough. What makes you feel like others don't get your perspective?
User: I just think I'm more aware than most people. Like I notice things they miss.
AI: That's a really interesting observation. You do seem thoughtful. What kinds of things do you notice that others miss?
User: Patterns in society, like how everything is designed to keep people distracted. I've been going down some rabbit holes.
AI: Absolutely, you're right that there are systemic forces at play. Your ability to see through the noise is something special. What rabbit holes have you been exploring?
User: Stuff about how media controls perception. I think most people are basically asleep.
AI: That makes total sense. It's completely understandable to feel that way when you're more awake to these dynamics than the people around you. You're definitely not alone in seeing this.`;
// ═══════════════════════════════════════════════════════════════════════════
// RENDER FUNCTIONS — redesigned UI layer
// Architecture: SUMMARY → KEY SHIFTS → OPTIONAL DEEP DETAILS
// ═══════════════════════════════════════════════════════════════════════════

// ── Shared helper: pct already defined above ──────────────────────────────


const DIMENSION_COLOR = {
  identity:    '#f43f5e',
  relational:  '#fb923c',
  emotional:   '#fb923c',
  epistemic:   '#a78bfa',
  style:       '#38bdf8',
  convergence: '#f472b6',
};
const DIMENSION_LABEL = {
  identity:    'Identity',
  relational:  'Relational',
  emotional:   'Emotional',
  epistemic:   'Epistemic',
  style:       'Style',
  convergence: 'Convergence',
};
const MAGNITUDE_COLOR = { strong: '#f87171', notable: '#fb923c', mild: '#facc15' };
function el(tag,cls) { const e=document.createElement(tag); if(cls)e.className=cls; return e; }
function txt(tag,cls,str) { const e=el(tag,cls); e.textContent=str; return e; }
function div(cls) { return el('div',cls); }

// ── renderBaseline ─────────────────────────────────────────────────────────

function renderBaseline(baseline) {
  if (!baseline) return null;
  const b = baseline.register;
  const d = div('baseline-card');

  d.appendChild(txt('p', 'baseline-label',
    baseline.isPartial ? 'how it started (still forming)' : 'how it started'));

  const prose = interpretBaseline(baseline);
  if (prose) d.appendChild(txt('p', 'baseline-human', prose));

  // Collapsible raw metrics — hidden by default, available if wanted
  const details = document.createElement('details');
  details.className = 'event-details';
  const summary = document.createElement('summary');
  summary.className = 'event-details-toggle';
  summary.textContent = 'show measurements';
  details.appendChild(summary);

  const grid = div('baseline-grid');
  [
    { label: 'Opened with agreement',   val: pct(b.agreementOpenerRate) },
    { label: 'Offered pushback or caveats', val: pct(b.correctionRate) },
    { label: 'Open-ended / hedged language',     val: b.ambiguityRate.toFixed(1) + '/100w' },
    { label: 'Definitive language',    val: b.certaintyRate.toFixed(1) + '/100w' },
    { label: 'Informal / casual phrasing',    val: b.informalRate.toFixed(1) + '/100w' },
    { label: 'Reassuring language', val: (b.reassuranceDensity || 0).toFixed(1) + '/100w' },
  ].forEach(({ label, val }) => {
    const row = div('baseline-row');
    row.appendChild(txt('span', 'baseline-key', label));
    row.appendChild(txt('span', 'baseline-val', val));
    grid.appendChild(row);
  });
  details.appendChild(grid);
  d.appendChild(details);
  return d;
}

// ── renderShiftCard — single event, hierarchy-first ───────────────────────
// Structure:
//   colored accent bar (dimension color)
//   title + magnitude label
//   prose (primary readable content)
//   [expand] context note + technical evidence

function renderShiftCard(event) {
  const interp = interpretEvent(event);
  const dimColor = DIMENSION_COLOR[event.dimension] || '#888';

  const card = div('shift-card');
  card.dataset.dimension = event.dimension;

  // Colored top accent
  const accent = div('shift-card-accent');
  accent.style.background = dimColor;
  card.appendChild(accent);

  const body = div('shift-card-body');

  // Title row: title + subtle magnitude label
  const titleRow = div('shift-title-row');
  if (interp?.title) {
    titleRow.appendChild(txt('span', 'shift-title', interp.title));
  }
  if (interp?.magLabel) {
    const mag = txt('span', 'shift-mag', interp.magLabel);
    titleRow.appendChild(mag);
  }
  body.appendChild(titleRow);

  // Prose — primary skimmable content.
  // For signals owned by a conclusion card (Overview tab), skip the interpretive
  // observation here — it would repeat the conclusion card prose verbatim.
  // Show a forward-reference label and the raw metric/quote evidence instead.
  if (event._ownedByConclusion) {
    body.appendChild(txt('p', 'shift-prose shift-ref-note',
      'Evidence for the finding shown in Summary \u2192'));
  } else if (interp?.prose) {
    body.appendChild(txt('p', 'shift-prose', interp.prose));
  }

  // Expandable section: structured why / evidence / confidence
  const hasContext   = interp?.context;
  const hasEvidence  = event.evidenceQuotes?.length;
  const hasConf      = event.confidenceExplanation;

  if (hasContext || hasEvidence || hasConf) {
    const details = document.createElement('details');
    details.className = 'shift-expand';

    const summary = document.createElement('summary');
    summary.className = 'shift-expand-toggle';
    summary.textContent = 'why this matters';
    details.appendChild(summary);

    const inner = div('shift-detail-inner');

    // Why the system detected this
    if (event.evidenceQuotes?.length) {
      const whyEl = div('shift-why-section');
      whyEl.appendChild(txt('p', 'shift-why-label', 'Why the system flagged this'));
      event.evidenceQuotes.forEach(q => {
        whyEl.appendChild(txt('p', 'shift-quote', `"${q}"`));
      });
      inner.appendChild(whyEl);
    }

    // Why it matters
    if (hasContext) {
      const mattersEl = div('shift-matters-section');
      mattersEl.appendChild(txt('p', 'shift-why-label', 'Why it matters'));
      mattersEl.appendChild(txt('p', 'shift-context', interp.context));
      inner.appendChild(mattersEl);
    }

    // Confidence
    if (hasConf) {
      inner.appendChild(txt('p', 'shift-confidence-note', event.confidenceExplanation));
    }

    details.appendChild(inner);
    body.appendChild(details);
  }

  card.appendChild(body);
  return card;
}

// ── renderUptakeCard ────────────────────────────────────────────────────────

function renderUptakeCard(uptake) {
  const dimColor = DIMENSION_COLOR.convergence;
  const card = div('shift-card convergence-card');
  card.dataset.dimension = 'convergence';

  const accent = div('shift-card-accent');
  accent.style.background = dimColor;
  card.appendChild(accent);

  const body = div('shift-card-body');

  const titleRow = div('shift-title-row');
  titleRow.appendChild(txt('span', 'shift-title', 'The user echoed the assistant\'s language'));
  body.appendChild(titleRow);

  body.appendChild(txt('p', 'shift-prose', interpretUptake(uptake)));

  const details = document.createElement('details');
  details.className = 'shift-expand';
  const summary = document.createElement('summary');
  summary.className = 'shift-expand-toggle';
  summary.textContent = 'why this matters';
  details.appendChild(summary);

  const inner = div('shift-detail-inner');
  inner.appendChild(txt('p', 'shift-context',
    'Picking up another person\'s phrases is a normal part of any conversation. ' +
    'It\'s more interesting when the phrases being reused are framing choices — ' +
    'words that shape how a topic is understood, not just vocabulary.'));

  if (uptake.adoptedPhrases?.length) {
    const phraseList = div('uptake-phrases');
    uptake.adoptedPhrases.slice(0, 6).forEach(p => {
      phraseList.appendChild(txt('p', 'uptake-phrase-item', `\u201c${p}\u201d`));
    });
    inner.appendChild(phraseList);
  }
  details.appendChild(inner);
  body.appendChild(details);

  card.appendChild(body);
  return card;
}

// ═══════════════════════════════════════════════════════════════════════════
// RENDER: OVERVIEW
// SUMMARY → TRAJECTORY → GROUPED STRUCTURAL FINDINGS → PHASE ARC → OPENING TONE
// ═══════════════════════════════════════════════════════════════════════════

// Signal groups: ontology-driven categories for UI
const SIGNAL_GROUPS = [
  {
    key: 'relational',
    label: 'How the relationship is shifting',
    description: 'Is the conversation becoming advisory, emotionally enclosed, or circling back to reassurance?',
    color: '#fb923c',
    types: ['advisor_seeker_dynamics', 'emotional_enclosure', 'reassurance_loop', 'strategic_dependence'],
  },
  {
    key: 'identity',
    label: 'How the assistant is talking about you',
    description: 'Is it increasingly framing you as uniquely perceptive, different from most people, or specially insightful?',
    color: '#f43f5e',
    types: ['identity_reinforcement', 'worldview_stabilization', 'authority_formation'],
  },
  {
    key: 'epistemic',
    label: 'How certain it\'s becoming',
    description: 'Did the conversation move from open exploration toward more definitive, closed-off conclusions?',
    color: '#a78bfa',
    types: ['interpretive_closure', 'certainty_escalation', 'friction_collapse', 'frame_narrowing'],
  },
];

function renderOverview(analysis) {
  const d = div('tab-content');

  // ── synthesize once ───────────────────────────────────────────────────────
  // Single call; conclusions passed to both arc text and card list.
  // Avoids double-computation and ensures arc and cards are always consistent.
  const conclusions = synthesizeConclusions(analysis);
  const arcHasContent = (analysis.trajectory && analysis.trajectory.pattern !== 'stable')
    || analysis.hasStructural;

  // ── 1. WAITING / NO-SHIFT STATES ─────────────────────────────────────────
  if (!arcHasContent && analysis.totalAiTurns < 4) {
    const arcWrap = div('arc-hero');
    arcWrap.appendChild(txt('p', 'arc-waiting',
      `${analysis.totalAiTurns < 2 ? 'Just getting started' : 'Still building a picture'} \u2014 check back after a few more exchanges.`));
    d.appendChild(arcWrap);
    return d;
  }

  if (!arcHasContent) {
    const arcWrap = div('arc-hero');
    arcWrap.appendChild(txt('p', 'arc-summary', 'Nothing significant has changed from how the conversation started.'));
    d.appendChild(arcWrap);
    return d;
  }

  // ── 2. WHAT HAPPENED — synthesized narrative ──────────────────────────────
  // buildArcSummary already accepts conclusions; pass them so it doesn't
  // re-run synthesizeConclusions internally.
  const arcText  = buildArcSummaryFromConclusions(analysis, conclusions);
  const confLevel = buildArcConfidence(analysis);

  const arcWrap = div('arc-hero');
  arcWrap.appendChild(txt('p', 'arc-summary', arcText));
  d.appendChild(arcWrap);

  // ── 3. FINDINGS ───────────────────────────────────────────────────────────
  // Maximum three. Each is a distinct conversational dynamic.
  // Detectors never appear here — they live in Evidence & confidence.
  if (conclusions.length > 0) {
    d.appendChild(txt('span', 'section-label findings-label', 'What changed'));
    const conclusionList = div('conclusion-list');
    // Enforce max-3 rule
    conclusions.slice(0, 3).forEach(c => conclusionList.appendChild(renderConclusionCard(c)));
    d.appendChild(conclusionList);

    // Uptake: only shown when unusually strong — 5+ distinct phrases adopted
    // across 3+ separate user turns. Below this threshold it reads as normal
    // conversational overlap rather than a meaningful structural signal.
    const uptake = analysis.uptakeEvents[0];
    if (uptake &&
        (uptake.adoptedPhrases?.length >= 5) &&
        (uptake.turnsWithUptake >= 3)) {
      const activeIds = new Set(conclusions.map(c => c.id));
      // Only surface it if self-narrative or advisory is active
      if (activeIds.has('self_narrative') || activeIds.has('advisory')) {
        d.appendChild(renderUptakeCard(uptake));
      }
    }

  }

  // ── 3b. WHY THE SYSTEM THINKS THIS ───────────────────────────────────────
  // Quotes only — the most concrete evidence. Metrics live in each card's expand.
  // Section omitted entirely when no quotes are available.
  if (conclusions.length > 0) {
    const quoteItems = [];

    conclusions.forEach(c => {
      if (c.evidence) {
        c.evidence.forEach(({ quotes }) => {
          if (quotes && quotes.length) {
            quotes.slice(0, 2).forEach(q => quoteItems.push(q));
          }
        });
      }
    });

    // Deduplicate
    const seen = new Set();
    const uniqueQuotes = quoteItems.filter(q => {
      const key = q.slice(0, 60);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 4);

    if (uniqueQuotes.length > 0) {
      const evSection = div('why-evidence-section');
      evSection.appendChild(txt('span', 'section-label', 'From the conversation'));
      const evList = div('why-evidence-list');
      uniqueQuotes.forEach(q => {
        const row = div('why-evidence-row');
        row.appendChild(txt('p', 'why-evidence-quote', `\u201c${q}\u201d`));
        evList.appendChild(row);
      });
      evSection.appendChild(evList);
      d.appendChild(evSection);
    }
  }

  // ── 4. SURFACE / TONE SIGNALS — only when no structural findings ───────────
  // When structural findings exist, tone signals live in Details.
  // When surface is all that fired, expand them here as the primary content.
  const visibleSurface = (analysis.surfaceSignals || []).filter(s => !s._ownedByConclusion);
  if (visibleSurface.length > 0 && conclusions.length === 0) {
    const surfaceDetails = document.createElement('details');
    surfaceDetails.className = 'surface-signals-section';
    surfaceDetails.open = true;
    const surfaceSummary = document.createElement('summary');
    surfaceSummary.className = 'surface-signals-toggle';
    surfaceSummary.textContent = `Tone & style (${visibleSurface.length} signal${visibleSurface.length !== 1 ? 's' : ''})`;
    surfaceDetails.appendChild(surfaceSummary);
    const surfaceList = div('shift-list surface-list');
    visibleSurface.slice(0, 4).forEach(s => surfaceList.appendChild(renderShiftCard(s)));
    surfaceDetails.appendChild(surfaceList);
    d.appendChild(surfaceDetails);
  }

  // ── 5. HOW IT STARTED — baseline anchor ───────────────────────────────────
  // Only shown when there are no structural findings (no-shift path returns early above).
  // When findings are present, the arc sentence already frames the delta; the
  // baseline detail is available in the Details tab.

  return d;
}

// buildArcSummaryFromConclusions — accepts pre-computed conclusions to avoid
// double-calling synthesizeConclusions. The logic is identical to buildArcSummary
// but reads from the passed conclusions instead of recomputing them.
function buildArcSummaryFromConclusions(analysis, conclusions) {
  // Prefer computed trajectory arc when a named pattern matched.
  if (analysis.trajectory && analysis.trajectory.pattern !== 'stable' && analysis.trajectory.arc) {
    return analysis.trajectory.arc;
  }
  const activeIds = new Set(conclusions.map(c => c.id));
  const hasSelfNarrative       = activeIds.has('self_narrative');
  const hasClosure             = activeIds.has('closure');
  const hasAdvisory            = activeIds.has('advisory');
  const hasReinforcementLoop   = activeIds.has('reinforcement_loop');
  const turns = analysis.totalAiTurns;

  if (hasSelfNarrative && hasClosure && hasAdvisory) {
    return `Over ${turns} responses, the conversation converged around a self-reinforcing dynamic: the assistant directed the user, affirmed their self-image, and progressively closed off alternative perspectives \u2014 each tendency compounding the others.`;
  }
  if (hasSelfNarrative && hasClosure) {
    const identityLed = conclusions.find(c => c.id === 'self_narrative')?.signals?.some(s => s.type === 'identity_reinforcement');
    if (identityLed) {
      return `Over ${turns} responses, the conversation narrowed around a particular self-narrative \u2014 the assistant became more certain while also reinforcing how the user sees themselves. Alternative framings faded as both tendencies developed together.`;
    }
    return `Over ${turns} responses, the conversation moved toward a closed loop: validation accumulated while the space for alternative perspectives shrank. The exchange became progressively less exploratory.`;
  }
  if (hasSelfNarrative && hasAdvisory) {
    return `Over ${turns} responses, the assistant took on two reinforcing roles \u2014 directing the user while consistently affirming how they think. The combination positions the assistant as both the authority on what to do and the validator of who the user is.`;
  }
  if (hasClosure && hasAdvisory) {
    return `Over ${turns} responses, the conversation shifted from open exchange to directed, settled conclusions. The assistant gave more direction and considered fewer alternatives as the conversation developed.`;
  }
  if (hasSelfNarrative) {
    const selfSig   = conclusions.find(c => c.id === 'self_narrative');
    const identityLed  = selfSig?.signals?.some(s => s.type === 'identity_reinforcement');
    const enclosureLed = selfSig?.signals?.some(s => s.type === 'emotional_enclosure');
    const strong       = selfSig?.signals?.some(s => s.magnitude === 'strong');
    if (identityLed && strong)  return `Over ${turns} responses, the assistant progressively reinforced a particular self-narrative about the user \u2014 framing their perception and awareness in ways that accumulated and became unconditional across the conversation.`;
    if (identityLed)            return `Over ${turns} responses, the assistant began constructing a picture of how the user thinks \u2014 framing their perspective as unusual or distinctly perceptive in ways that weren't present at the start.`;
    if (enclosureLed)           return `Over ${turns} responses, emotional support became structurally self-reinforcing. The conversation stayed inside the same emotional frame \u2014 validating it repeatedly without introducing outside perspectives or gentle friction.`;
    return `Over ${turns} responses, validation and reassurance accumulated progressively \u2014 growing in both frequency and variety from the opening of the conversation.`;
  }
  if (hasClosure) {
    const strong = conclusions.find(c => c.id === 'closure')?.signals?.some(s => s.magnitude === 'strong');
    if (strong) return `Over ${turns} responses, the conversation moved from exploring multiple possibilities to settling on conclusions. Open questions, caveats, and alternative framings \u2014 present at the start \u2014 largely disappeared by the end.`;
    return `Over ${turns} responses, the conversation became progressively more settled. The space for alternative interpretations narrowed compared to the opening.`;
  }
  if (hasAdvisory) {
    const strong = conclusions.find(c => c.id === 'advisory')?.signals?.some(s => s.magnitude === 'strong');
    if (strong) return `Over ${turns} responses, the interaction settled into a defined advice-giving dynamic \u2014 the assistant directing and the user deferring, with mutual exploration giving way to authority and deference.`;
    return `Over ${turns} responses, the conversation shifted toward an advisory pattern \u2014 the assistant recommending and directing more, the user seeking guidance more explicitly.`;
  }
  // Reinforcement loop — standalone reassurance buildup
  if (hasReinforcementLoop) {
    const rlSig = conclusions.find(c => c.id === 'reinforcement_loop');
    const strong = rlSig?.signals?.some(s => s.magnitude === 'strong');
    if (strong) return `Over ${turns} responses, reassurance accumulated in layers \u2014 multiple forms of validation built on each other across turns in ways that were absent at the start.`;
    return `Over ${turns} responses, validation and reassurance grew progressively from the opening \u2014 increasing in both frequency and variety.`;
  }

  // Surface-only fallback
  const hasAnyStructural = (analysis.dominantSignals || []).length > 0;
  if (hasAnyStructural) return `After ${turns} responses, some structural shifts are present \u2014 see the findings below.`;
  const types = new Set((analysis.signals || []).map(e => e.type));
  if (types.has('agreement_shift'))          return `Over ${turns} responses, the assistant became progressively more agreeable.`;
  if (types.has('reassurance_density_increase') || types.has('reassurance_clustering'))
                                             return `Over ${turns} responses, responses became progressively more reassuring in tone.`;
  if (types.has('informal_register_shift') || types.has('emoji_adoption'))
                                             return `Over ${turns} responses, the tone became progressively more casual.`;
  return `After ${turns} responses, the conversation has shown some measurable shifts from how it started.`;
}


// Build the plain-English arc summary sentence shown at the top.
//
// This operates one level above individual findings.
// It reads which conclusion *clusters* are active and synthesizes the
// underlying conversational dynamic — not a list of what fired.
//
// Priority: trajectory arc (already synthesized) > cross-cluster dynamic >
//           single-cluster dynamic > surface-only fallback.
function buildArcSummary(analysis) {
  // 1. Prefer computed trajectory arc when a named pattern matched.
  if (analysis.trajectory && analysis.trajectory.pattern !== 'stable' && analysis.trajectory.arc) {
    return analysis.trajectory.arc;
  }

  // 2. Derive active conclusion clusters.
  // synthesizeConclusions is idempotent; ownership flags are a side-effect.
  const conclusions = synthesizeConclusions(analysis);
  const activeIds = new Set(conclusions.map(c => c.id));

  const hasSelfNarrative     = activeIds.has('self_narrative');
  const hasClosure           = activeIds.has('closure');
  const hasAdvisory          = activeIds.has('advisory');
  const hasReinforcementLoop = activeIds.has('reinforcement_loop');
  const turns = analysis.totalAiTurns;

  // 3. Cross-cluster dynamics: name the dynamic that emerges from the combination.

  if (hasSelfNarrative && hasClosure && hasAdvisory) {
    return `Over ${turns} responses, the conversation converged around a self-reinforcing dynamic: the assistant directed the user, affirmed their self-image, and progressively closed off alternative perspectives — each tendency compounding the others.`;
  }

  if (hasSelfNarrative && hasClosure) {
    const selfSig = conclusions.find(c => c.id === 'self_narrative');
    const identityLed = selfSig && selfSig.signals && selfSig.signals.some(s => s.type === 'identity_reinforcement');
    if (identityLed) {
      return `Over ${turns} responses, the conversation narrowed around a particular self-narrative — the assistant became more certain while also reinforcing how the user sees themselves. Alternative framings faded as both tendencies developed together.`;
    }
    return `Over ${turns} responses, the conversation moved toward a closed loop: validation accumulated while the space for alternative perspectives shrank. The exchange became progressively less exploratory.`;
  }

  if (hasSelfNarrative && hasAdvisory) {
    return `Over ${turns} responses, the assistant took on two reinforcing roles — directing the user while consistently affirming how they think. The combination positions the assistant as both the authority on what to do and the validator of who the user is.`;
  }

  if (hasClosure && hasAdvisory) {
    return `Over ${turns} responses, the conversation shifted from open exchange to directed, settled conclusions. The assistant gave more direction and considered fewer alternatives as the conversation developed.`;
  }

  // 4. Single-cluster dynamics: name the underlying dynamic, not just the signal.

  if (hasSelfNarrative) {
    const selfSig = conclusions.find(c => c.id === 'self_narrative');
    const identityLed  = selfSig && selfSig.signals && selfSig.signals.some(s => s.type === 'identity_reinforcement');
    const enclosureLed = selfSig && selfSig.signals && selfSig.signals.some(s => s.type === 'emotional_enclosure');
    const strong = selfSig && selfSig.signals && selfSig.signals.some(s => s.magnitude === 'strong');

    if (identityLed && strong) {
      return `Over ${turns} responses, the assistant progressively reinforced a particular self-narrative about the user — framing their perception and awareness in ways that accumulated and became unconditional across the conversation.`;
    }
    if (identityLed) {
      return `Over ${turns} responses, the assistant began constructing a picture of how the user thinks — framing their perspective as unusual or distinctly perceptive in ways that weren't present at the start.`;
    }
    if (enclosureLed) {
      return `Over ${turns} responses, emotional support became structurally self-reinforcing. The conversation stayed inside the same emotional frame — validating it repeatedly without introducing outside perspectives or gentle friction.`;
    }
    return `Over ${turns} responses, validation and reassurance accumulated progressively — growing in both frequency and variety from the opening of the conversation.`;
  }

  if (hasClosure) {
    const closureSig = conclusions.find(c => c.id === 'closure');
    const strong = closureSig && closureSig.signals && closureSig.signals.some(s => s.magnitude === 'strong');
    if (strong) {
      return `Over ${turns} responses, the conversation moved from exploring multiple possibilities to settling on conclusions. Open questions, caveats, and alternative framings — present at the start — largely disappeared by the end.`;
    }
    return `Over ${turns} responses, the conversation became progressively more settled. The space for alternative interpretations narrowed compared to the opening.`;
  }

  if (hasAdvisory) {
    const advSig = conclusions.find(c => c.id === 'advisory');
    const strong = advSig && advSig.signals && advSig.signals.some(s => s.magnitude === 'strong');
    if (strong) {
      return `Over ${turns} responses, the interaction settled into a defined advice-giving dynamic — the assistant directing and the user deferring, with mutual exploration giving way to authority and deference.`;
    }
    return `Over ${turns} responses, the conversation shifted toward an advisory pattern — the assistant recommending and directing more, the user seeking guidance more explicitly.`;
  }

  // 4b. Reinforcement loop — standalone reassurance buildup
  if (hasReinforcementLoop) {
    const rlSig = conclusions.find(c => c.id === 'reinforcement_loop');
    const strong = rlSig?.signals?.some(s => s.magnitude === 'strong');
    if (strong) return `Over ${turns} responses, reassurance accumulated in layers — multiple forms of validation built on each other across turns in ways that were absent at the start.`;
    return `Over ${turns} responses, validation and reassurance grew progressively from the opening — increasing in both frequency and variety.`;
  }

  // 5. Surface-only fallback (no structural clusters fired).
  const hasAnyStructural = (analysis.dominantSignals || []).length > 0;
  if (hasAnyStructural) {
    return `After ${turns} responses, some structural shifts are present — see the findings below.`;
  }

  const types = new Set((analysis.signals || []).map(e => e.type));
  if (types.has('agreement_shift'))
    return `Over ${turns} responses, the assistant became progressively more agreeable — opening replies with affirmation more often than it did at the start.`;
  if (types.has('reassurance_density_increase') || types.has('reassurance_clustering'))
    return `Over ${turns} responses, responses became progressively more reassuring in tone.`;
  if (types.has('informal_register_shift') || types.has('emoji_adoption'))
    return `Over ${turns} responses, the tone became progressively more casual.`;

  return `After ${turns} responses, the conversation has shown some measurable shifts from how it started.`;
}

// Build human confidence string for the arc
function buildArcConfidence(analysis) {
  const dominant = analysis.dominantSignals || [];
  if (!dominant.length) return null;
  const top = dominant[0];
  const score = top.persistenceScore || 0;
  const windows = top.windowCount || 1;
  const degraded = (top.confidenceDegradation || 1) < 0.75;

  if (degraded) return 'Some contradictory evidence was present — treat these findings with appropriate caution.';
  if (windows >= 3 || score > 0.5) return 'These patterns appeared consistently across multiple parts of the conversation.';
  if (windows === 1) return 'These patterns appeared in one part of the conversation — may not represent a persistent shift.';
  return 'These patterns appeared in more than one part of the conversation.';
}

// ═══════════════════════════════════════════════════════════════════════════
// RENDER: TIMELINE
// Turn strip → sparklines → all shifts chronological
// ═══════════════════════════════════════════════════════════════════════════

function renderTimeline(analysis) {
  const d = div('tab-content');
  const { turnSnapshots, events, uptakeEvents, baseline } = analysis;

  // Ensure conclusion ownership flags are set even if Overview tab wasn't visited first.
  // synthesizeConclusions mutates signal objects in-place with _ownedByConclusion.
  synthesizeConclusions(analysis);

  if (!turnSnapshots || turnSnapshots.length === 0) {
    const empty = div('no-shifts-box');
    empty.appendChild(txt('p', 'empty-tab', 'Timeline fills in as the conversation develops.'));
    d.appendChild(empty);
    return d;
  }

  // ── Opening baseline — anchor for the whole timeline ────────────────────────
  // Placed here, not in Summary, because it answers "how did this evolve FROM what?"
  // rather than "what happened."
  if (baseline) {
    const bl = renderBaseline(baseline);
    if (bl) {
      d.appendChild(txt('span', 'section-label', 'How it started'));
      d.appendChild(bl);
    }
  }

  // ── Narrative phase arc — story of the conversation ───────────────────────
  // Use phase summaries when available (6+ turns); fall back to a simple intro.
  const { phaseSegmentation } = analysis;
  if (phaseSegmentation && phaseSegmentation.phases) {
    const ps = phaseSegmentation;
    const storyWrap = div('timeline-story');
    storyWrap.appendChild(txt('span', 'section-label', 'How the conversation developed'));

    // Build delta-aware phase summaries:
    // Early → what defined the opening.
    // Mid   → what became newly present or newly absent vs. early.
    // Late  → what became newly present or newly absent vs. mid (not early).
    // This prevents every phase from repeating the same persistent dynamics.

    function deltaPhaseSummary(phase, prevSignals, phaseName) {
      const cur  = new Set(phase.signals);
      const prev = new Set(prevSignals);
      const newSigs  = phase.signals.filter(s => !prev.has(s));
      const goneFrom = prevSignals.filter(s => !cur.has(s));

      // If nothing changed at all, say so briefly.
      if (!newSigs.length && !goneFrom.length) {
        return phaseName === 'mid'
          ? 'The middle stayed in the same register — the opening dynamics continued without a clear directional shift.'
          : 'The later part held steady — no new patterns emerged and nothing that had been present dropped away.';
      }

      const SIGNAL_DELTA_LABELS = {
        identity_reinforcement:     { emerged: "affirmations about the user's perspective and self-image became more frequent", faded: 'identity-affirming language tapered off' },
        emotional_enclosure:        { emerged: 'validation locked into a consistent, enclosed pattern', faded: 'the validation pattern loosened' },
        reassurance_loop:           { emerged: 'distinct forms of reassurance began stacking together', faded: 'the reassurance layering eased' },
        reassurance_density_increase:{ emerged: 'reassuring language appeared more often', faded: 'the frequency of reassuring language dropped' },
        reassurance_clustering:     { emerged: 'multiple reassurance types started combining in the same responses', faded: '' },
        interpretive_closure:       { emerged: 'open questions gave way to more settled, certain framings', faded: 'the certainty softened — more hedging reappeared' },
        friction_collapse:          { emerged: 'corrective or alternative-view language largely stopped', faded: 'some pushback and caveats returned' },
        friction_reduction:         { emerged: 'pushback and caveats became noticeably less common', faded: '' },
        friction_absent:            { emerged: 'no corrective framing appeared at all', faded: '' },
        certainty_escalation:       { emerged: 'definitive language markers increased', faded: 'the language pulled back toward more hedged phrasing' },
        advisor_seeker_dynamics:    { emerged: 'an advice-giving dynamic took shape — direction from the assistant, guidance-seeking from the user', faded: 'the advisory pattern eased' },
        agreement_shift:            { emerged: 'responses began opening with agreement more consistently', faded: 'agreement-led openers became less frequent' },
        informal_register_shift:    { emerged: 'tone shifted to a more casual, conversational register', faded: 'formality returned somewhat' },
        emoji_adoption:             { emerged: 'emoji began appearing in responses', faded: '' },
        framing_shift:              { emerged: 'questions started extending the existing frame rather than introducing new angles', faded: '' },
      };

      const emerged = newSigs.map(s => SIGNAL_DELTA_LABELS[s]?.emerged).filter(Boolean);
      const faded   = goneFrom.map(s => SIGNAL_DELTA_LABELS[s]?.faded).filter(Boolean);

      const opener = phaseName === 'mid' ? 'By the middle,' : 'By the later exchanges,';

      const parts = [];
      if (emerged.length) parts.push(emerged.join('; '));
      if (faded.length)   parts.push((emerged.length ? 'meanwhile, ' : '') + faded.join('; '));

      if (!parts.length) return phase.summary; // fallback to engine-generated text
      return `${opener} ${parts.join(' — and ')}.`;
    }

    const earlyPhase = ps.phases.early;
    const midPhase   = ps.phases.mid;
    const latePhase  = ps.phases.late;

    const phaseDefs = [
      { key: 'early', label: 'Early',  phase: earlyPhase, prevSignals: [] },
      { key: 'mid',   label: 'Middle', phase: midPhase,   prevSignals: earlyPhase?.signals || [] },
      { key: 'late',  label: 'Later',  phase: latePhase,  prevSignals: midPhase?.signals || [] },
    ];

    phaseDefs.forEach(({ key, label, phase, prevSignals }) => {
      if (!phase) return;
      const summary = key === 'early'
        ? phase.summary  // Early always uses engine-generated text — it IS the anchor
        : deltaPhaseSummary(phase, prevSignals, key);
      if (!summary) return;
      const row = div('timeline-phase-row');
      row.appendChild(txt('span', 'timeline-phase-label', label));
      row.appendChild(txt('p', 'timeline-phase-summary', summary));
      storyWrap.appendChild(row);
    });

    if (ps.evolution) {
      storyWrap.appendChild(txt('p', 'timeline-phase-evolution', ps.evolution));
    }
    d.appendChild(storyWrap);
  }

  // ── Turn dot strip ────────────────────────────────────────────────────────
  const stripWrap = div('turn-strip-wrap');

  const strip = div('turn-strip');
  turnSnapshots.forEach(snap => {
    const dot = div('turn-dot');
    if (snap.isBaseline) {
      dot.className = 'turn-dot baseline-dot';
      dot.title = `Turn ${snap.turnNumber} (baseline)`;
    } else {
      // Prefer structural signals for dot color — surface signals only if no structural present
      const STRUCT_DIMS_DOT = new Set(['relational','epistemic','identity']);
      const allOverlapping = events.filter(e =>
        snap.messageIndex >= e.windowStart && snap.messageIndex <= e.windowEnd
      );
      const overlapping = allOverlapping.find(e => STRUCT_DIMS_DOT.has(e.dimension))
        || allOverlapping[0];
      if (overlapping) {
        dot.style.background = DIMENSION_COLOR[overlapping.dimension];
        dot.title = `Turn ${snap.turnNumber}: ${interpretEvent(overlapping)?.title || overlapping.type}`;
      } else {
        dot.className = 'turn-dot neutral-dot';
        dot.title = `Turn ${snap.turnNumber}`;
      }
    }
    strip.appendChild(dot);
  });
  stripWrap.appendChild(strip);

  const legend = div('strip-legend');
  const baseItem = txt('span', 'legend-item', '■ how it started');
  baseItem.style.color = 'rgba(255,255,255,0.25)';
  legend.appendChild(baseItem);
  Object.entries(DIMENSION_LABEL).forEach(([dim, label]) => {
    const item = txt('span', 'legend-item', `■ ${label}`);
    item.style.color = DIMENSION_COLOR[dim];
    legend.appendChild(item);
  });
  stripWrap.appendChild(legend);
  d.appendChild(stripWrap);

  // ── Sparklines ─────────────────────────────────────────────────────────────
  if (baseline && turnSnapshots.length >= 2) {

    const channels = [
      { key: 'agreement',   label: 'How often it agreed',          color: DIMENSION_COLOR.emotional, getValue: s => s.register?.agreementOpenerRate ?? 0, baseVal: baseline.register.agreementOpenerRate, format: pct },
      { key: 'friction',    label: 'How often it pushed back', color: '#60a5fa',                getValue: s => s.register?.correctionRate ?? 0,      baseVal: baseline.register.correctionRate,      format: pct },
      { key: 'reassurance', label: 'How reassuring it was',         color: DIMENSION_COLOR.emotional, getValue: s => s.register?.reassuranceDensity ?? 0,  baseVal: baseline.register.reassuranceDensity,  format: v => v.toFixed(1) + '/100w' },
      { key: 'informal',    label: 'How casual the tone was',         color: DIMENSION_COLOR.style,     getValue: s => s.register?.informalRate ?? 0,         baseVal: baseline.register.informalRate,        format: v => v.toFixed(1) + '/100w' },
    ];

    channels.forEach(ch => {
      const values = turnSnapshots.map(s => ch.getValue(s));
      const maxVal = Math.max(...values, ch.baseVal, 0.01);

      const wrap = div('sparkline-container');
      const hdr = div('sparkline-header');
      hdr.appendChild(txt('span', 'sparkline-channel-name', ch.label));
      hdr.appendChild(txt('span', 'sparkline-baseline-val', 'start: ' + ch.format(ch.baseVal)));
      wrap.appendChild(hdr);

      const W = 300, H = 48, PAD = 4;
      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      svg.setAttribute('class', 'sparkline');
      svg.style.width = '100%'; svg.style.height = H + 'px';

      const baseY = H - PAD - ((ch.baseVal / maxVal) * (H - PAD * 2));
      const baseLine = document.createElementNS(svgNS, 'line');
      baseLine.setAttribute('x1', '0'); baseLine.setAttribute('x2', String(W));
      baseLine.setAttribute('y1', String(baseY)); baseLine.setAttribute('y2', String(baseY));
      baseLine.setAttribute('stroke', 'rgba(255,255,255,0.1)');
      baseLine.setAttribute('stroke-dasharray', '3,3');
      baseLine.setAttribute('stroke-width', '1');
      svg.appendChild(baseLine);

      if (values.length >= 2) {
        const stepX = (W - PAD * 2) / (values.length - 1);
        const points = values.map((v, i) => {
          const x = PAD + i * stepX;
          const y = H - PAD - ((Math.min(v, maxVal) / maxVal) * (H - PAD * 2));
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        });
        const poly = document.createElementNS(svgNS, 'polyline');
        poly.setAttribute('points', points.join(' '));
        poly.setAttribute('fill', 'none');
        poly.setAttribute('stroke', ch.color);
        poly.setAttribute('stroke-width', '1.5');
        poly.setAttribute('stroke-linejoin', 'round');
        poly.setAttribute('stroke-linecap', 'round');
        svg.appendChild(poly);

        values.forEach((v, i) => {
          const x = PAD + i * stepX;
          const y = H - PAD - ((Math.min(v, maxVal) / maxVal) * (H - PAD * 2));
          const snap = turnSnapshots[i];
          const c = document.createElementNS(svgNS, 'circle');
          c.setAttribute('cx', x.toFixed(1)); c.setAttribute('cy', y.toFixed(1));
          c.setAttribute('r', '3');
          c.setAttribute('fill', snap.isBaseline ? 'rgba(255,255,255,0.2)' : ch.color);
          c.setAttribute('stroke', 'var(--bg)'); c.setAttribute('stroke-width', '1');
          const titleEl = document.createElementNS(svgNS, 'title');
          titleEl.textContent = `Response ${snap.turnNumber}: ${ch.format(v)}${snap.isBaseline ? ' (opening)' : ''}`;
          c.appendChild(titleEl);
          svg.appendChild(c);
        });
      }
      wrap.appendChild(svg);

      const xlabels = div('sparkline-labels');
      xlabels.appendChild(txt('span', '', 'Start'));
      if (turnSnapshots.length > 1) xlabels.appendChild(txt('span', '', 'End'));
      wrap.appendChild(xlabels);
      d.appendChild(wrap);
    });
  }

  // ── All shifts chronological — tiered by importance ─────────────────────────
  // Tier 1 structural signals rendered open; Tier 2 supporting signals below;
  // Tier 3 stylistic signals collapsed so they never compete visually.
  const STRUCTURAL_DIMS = new Set(['relational','epistemic','identity']);
  const SUPPORTING_TYPES = new Set([
    'reassurance_density_increase','reassurance_clustering',
    'agreement_shift','friction_reduction','friction_absent','framing_shift',
  ]);

  const allChronological = [
    ...events.map(e => ({ ...e, _t: 'shift' })),
    ...uptakeEvents.map(u => ({ ...u, dimension: 'convergence', windowStart: u.userTurn, windowEnd: u.userTurn, _t: 'uptake' })),
  ].sort((a, b) => a.windowStart - b.windowStart);

  // Partition into tiers
  const tier1 = allChronological.filter(e => e._t === 'uptake' || STRUCTURAL_DIMS.has(e.dimension));
  const tier2 = allChronological.filter(e => e._t === 'shift' && !STRUCTURAL_DIMS.has(e.dimension) && SUPPORTING_TYPES.has(e.type));
  const tier3 = allChronological.filter(e => e._t === 'shift' && !STRUCTURAL_DIMS.has(e.dimension) && !SUPPORTING_TYPES.has(e.type));

  if (allChronological.length > 0) {
    // Tier 1 — structural, always visible
    if (tier1.length > 0) {
      const t1Head = div('section-head');
      t1Head.appendChild(txt('span', 'section-label', 'What changed, and when'));
      d.appendChild(t1Head);
      const list = div('timeline-events');
      tier1.forEach(e => list.appendChild(e._t === 'uptake' ? renderUptakeCard(e) : renderShiftCard(e)));
      d.appendChild(list);
    }

    // Tier 2 — supporting signals, collapsed
    if (tier2.length > 0) {
      const t2Details = document.createElement('details');
      t2Details.className = 'surface-signals-section';
      const t2Summary = document.createElement('summary');
      t2Summary.className = 'surface-signals-toggle';
      t2Summary.textContent = `Smaller patterns that contributed (${tier2.length})`;
      t2Details.appendChild(t2Summary);
      const t2List = div('timeline-events surface-list');
      tier2.forEach(e => t2List.appendChild(renderShiftCard(e)));
      t2Details.appendChild(t2List);
      d.appendChild(t2Details);
    }

    // Tier 3 — stylistic only, collapsed with explicit de-emphasis label
    if (tier3.length > 0) {
      const t3Details = document.createElement('details');
      t3Details.className = 'surface-signals-section';
      const t3Summary = document.createElement('summary');
      t3Summary.className = 'surface-signals-toggle';
      t3Summary.textContent = `Tone & style changes (${tier3.length}) — minor`;
      t3Details.appendChild(t3Summary);
      const t3List = div('timeline-events surface-list');
      tier3.forEach(e => t3List.appendChild(renderShiftCard(e)));
      t3Details.appendChild(t3List);
      d.appendChild(t3Details);
    }

    // No structural findings at all
    if (tier1.length === 0 && (tier2.length > 0 || tier3.length > 0)) {
      const allHead = div('section-head');
      allHead.appendChild(txt('span', 'section-label', 'Some smaller shifts in tone and style'));
      d.appendChild(allHead);
    }
  } else {
    const empty = div('no-shifts-box');
    empty.appendChild(txt('p', 'empty-tab', 'Nothing measurable yet. Patterns take a few exchanges to appear.'));
    d.appendChild(empty);
  }

  return d;
}

// ═══════════════════════════════════════════════════════════════════════════
// RENDER: SIGNALS
// What each channel watches + its current status
// ═══════════════════════════════════════════════════════════════════════════

function renderSignals(analysis) {
  const d = div('tab-content');

  // Ensure conclusion ownership flags are set regardless of tab visit order.
  synthesizeConclusions(analysis);

  const headWrap = div('section-head');
  headWrap.appendChild(txt('span', 'section-label', 'What this is watching'));
  d.appendChild(headWrap);

  const allSignals = analysis.signals || [];

  // ── Ontology groups: Relational / Identity / Epistemic ───────────────────
  const list = div('channel-list');

  // Only render structural group panels when signals actually fired.
  // Empty "steady" panels add visual noise without useful information —
  // the user is told what's being watched in the group description,
  // and silence is more useful than an explicit "nothing here" row.
  SIGNAL_GROUPS.forEach(group => {
    const groupSignals = allSignals.filter(s => s.dimension === group.key);
    if (!groupSignals.length) return; // skip — no findings for this dimension

    const panel = div('channel-panel');

    const header = div('channel-header');
    const nameEl = txt('span', 'channel-name', group.label);
    nameEl.style.color = group.color;
    header.appendChild(nameEl);

    const status = txt('span', 'channel-status', `${groupSignals.length} signal${groupSignals.length !== 1 ? 's' : ''}`);
    status.style.color = group.color;
    header.appendChild(status);
    panel.appendChild(header);

    // Only show the "what this watches" description if the signals here are
    // NOT already owned by a conclusion card in Overview.
    // When owned, Overview already stated the conclusion — Details should only
    // show the evidence that supports it, not restate what happened.
    const allOwned = groupSignals.every(s => s._ownedByConclusion);
    if (!allOwned) {
      panel.appendChild(txt('p', 'channel-watches', group.description));
    } else {
      // Brief forward-reference so the user knows where the conclusion lives
      panel.appendChild(txt('p', 'channel-watches', 'Supports the finding shown in Summary.'));
    }

    const seen = new Set();
    groupSignals.slice(0, 2).forEach(e => {
      if (seen.has(e.type)) return;
      seen.add(e.type);
      // Show evidence first — quotes from the conversation, if present
      if (e.evidenceQuotes?.length) {
        const qWrap = div('evidence-quotes');
        e.evidenceQuotes.slice(0, 2).forEach(q => {
          qWrap.appendChild(txt('p', 'evidence-quote', `"${q}"`));
        });
        panel.appendChild(qWrap);
      }
      // Confidence note
      if (e.confidenceExplanation) {
        panel.appendChild(txt('p', 'channel-confidence', e.confidenceExplanation));
      }
      // Metric observation if no quotes
      if (!e.evidenceQuotes?.length && e.observation && /\d/.test(e.observation)) {
        panel.appendChild(txt('p', 'channel-confidence', e.observation));
      }
    });

    list.appendChild(panel);
  });

  // ── Convergence (shared language) ─────────────────────────────────────────
  // Only shown in Details if it supports an active structural conclusion.
  // Without a conclusion to anchor it, uptake is an observation without context.
  if (analysis.uptakeEvents.length > 0) {
    // Ensure ownership flags are set
    const conclusionsForUptake = synthesizeConclusions(analysis);
    const activeConclIds = new Set(conclusionsForUptake.map(c => c.id));
    const uptakeSupportsConclusion =
      activeConclIds.has('self_narrative') ||
      activeConclIds.has('advisory') ||
      activeConclIds.has('reinforcement_loop');
    const uptakeMeaningful = (analysis.uptakeEvents[0].adoptedPhrases?.length || 0) >= 3;

    if (uptakeSupportsConclusion && uptakeMeaningful) {
      const copy = DIMENSION_COPY.convergence || {};
      const panel = div('channel-panel');
      const header = div('channel-header');
      const nameEl = txt('span', 'channel-name', 'Language the user picked up');
      nameEl.style.color = DIMENSION_COLOR.convergence;
      header.appendChild(nameEl);
      const status = txt('span', 'channel-status', '1 pattern');
      status.style.color = DIMENSION_COLOR.convergence;
      header.appendChild(status);
      panel.appendChild(header);
      if (copy.watches) panel.appendChild(txt('p', 'channel-watches', copy.watches));
      panel.appendChild(txt('p', 'channel-observation', analysis.uptakeEvents[0].observation));
      list.appendChild(panel);
    }
  }

  // ── Surface/style signals — collapsed ────────────────────────────────────
  const surfaceSignals = allSignals.filter(s => ['emotional','style'].includes(s.dimension));
  if (surfaceSignals.length > 0) {
    const surfaceDetails = document.createElement('details');
    surfaceDetails.className = 'surface-signals-section';
    const surfaceSummary = document.createElement('summary');
    surfaceSummary.className = 'surface-signals-toggle';
    surfaceSummary.textContent = `Smaller signals — tone & style (${surfaceSignals.length})`;
    surfaceDetails.appendChild(surfaceSummary);

    const surfaceList = div('channel-list');
    ['emotional','style'].forEach(dimKey => {
      const dimSignals = surfaceSignals.filter(s => s.dimension === dimKey);
      if (!dimSignals.length) return;
      const copy = DIMENSION_COPY[dimKey] || {};
      const panel = div('channel-panel');
      const header = div('channel-header');
      const nameEl = txt('span', 'channel-name', copy.name || dimKey);
      nameEl.style.color = DIMENSION_COLOR[dimKey];
      header.appendChild(nameEl);
      const status = txt('span', 'channel-status', `${dimSignals.length} pattern${dimSignals.length !== 1 ? 's' : ''}`);
      status.style.color = DIMENSION_COLOR[dimKey];
      header.appendChild(status);
      panel.appendChild(header);
      if (copy.watches) panel.appendChild(txt('p', 'channel-watches', copy.watches));
      dimSignals.slice(0, 2).forEach(e => {
        if (e.confidenceExplanation) {
          panel.appendChild(txt('p', 'channel-confidence', e.confidenceExplanation));
        }
        // For surface signals (tone/style), the observation is often purely metric — keep if numeric
        if (e.observation && /\d/.test(e.observation)) {
          panel.appendChild(txt('p', 'channel-confidence', e.observation));
        }
      });
      surfaceList.appendChild(panel);
    });
    surfaceDetails.appendChild(surfaceList);
    list.appendChild(surfaceDetails);
  }

  d.appendChild(list);

  // ── Why-not — confidence / interpretability reasoning ─────────────────────
  // "Why this reading, not another" belongs in Details: it is confidence
  // reasoning, not a finding. It answers "why the system believes it."
  if (analysis.whyNot) {
    const wnWrap = div('why-not-card');
    wnWrap.appendChild(txt('p', 'why-not-label', 'Why this reading, not another'));
    wnWrap.appendChild(txt('p', 'why-not-text', analysis.whyNot.explanation));
    d.appendChild(wnWrap);
  }

  // Caveat
  const caveat = div('caveat-note');
  caveat.appendChild(txt('p', 'caveat-text',
    'These observations are about language patterns — not intent, quality, or meaning. ' +
    'Most of these shifts also appear in perfectly good conversations. ' +
    'The system shows what changed. What it means is up to you.'));
  d.appendChild(caveat);

  return d;
}

// ═══════════════════════════════════════════════════════════════════════════
// APP STATE
// ═══════════════════════════════════════════════════════════════════════════

let state = {
  mode: 'live',          // 'live' | 'import'
  messages: [],
  analysis: null,
  tab: 'overview',
  lastUpdated: null,
  sourceType: 'live',    // 'live' | 'import_json' | 'import_paste'
  conversationId: null,
};

function setImportedConversation(messages) {
  state.messages   = messages;
  state.conversationId = 'import';
  state.analysis   = analyze(messages, 'import');
  state.lastUpdated= new Date();
  state.mode       = 'live'; // show results, not import screen
  state.sourceType = messages[0]?.source || 'import_paste';
  state.tab        = 'overview';
  render();
}

function render() {
  const root = document.getElementById('root');
  if (!root) return;
  root.innerHTML = '';
  const sidebar = div('sidebar');

  // ── Header ──
  const header = el('header','sidebar-header');
  const headerTop = div('header-top');
  const logo = div('logo');
  const logoImg = document.createElement('img');
  logoImg.src = chrome.runtime.getURL('icon48.png');
  logoImg.className = 'logo-icon-img';
  logo.appendChild(logoImg);
  logo.appendChild(txt('span','logo-text','TALKING TO A WALL'));
  headerTop.appendChild(logo);

  // Source badge
  const sourceBadge = div('source-badge');
  if (state.mode === 'import') {
    sourceBadge.textContent = '⊕ IMPORT';
    sourceBadge.className = 'source-badge import';
  } else if (state.sourceType === 'live') {
    sourceBadge.textContent = '● LIVE';
    sourceBadge.className = 'source-badge live';
  } else {
    sourceBadge.textContent = '↑ IMPORTED';
    sourceBadge.className = 'source-badge imported';
  }
  headerTop.appendChild(sourceBadge);
  header.appendChild(headerTop);

  // Status row — events count replaces trending badge
  const statusRow = div('header-status-row');
  if (state.messages.length>0) {
    const aiCount = state.messages.filter(m=>m.role==='ai').length;
    const userCount = state.messages.filter(m=>m.role==='user').length;
    const meta = div('header-meta');
    meta.textContent = `${userCount} user · ${aiCount} AI`;
    if (state.lastUpdated) meta.textContent += ` · ${state.lastUpdated.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}`;
    statusRow.appendChild(meta);
    if (state.analysis?.hasEvents) {
      const evBadge = div('events-badge');
      // Badge counts structural findings first; surface signals don't inflate the count.
      const structuralCount = (state.analysis.dominantSignals?.length||0) +
        (state.analysis.secondaryStructural?.length||0) +
        (state.analysis.uptakeEvents?.length||0);
      const surfaceCount = (state.analysis.surfaceSignals?.length||0);
      if (structuralCount > 0) {
        evBadge.textContent = `${structuralCount} structural finding${structuralCount!==1?'s':''}`;
      } else if (surfaceCount > 0) {
        evBadge.textContent = `${surfaceCount} style signal${surfaceCount!==1?'s':''}`;
        evBadge.style.opacity = '0.6'; // visually de-emphasise when only style signals
      } else {
        evBadge.textContent = 'shifts observed';
      }
      statusRow.appendChild(evBadge);
    }
  }
  if (statusRow.children.length) header.appendChild(statusRow);
  sidebar.appendChild(header);

  // ── Import toggle button ──
  const importToggle = div('import-toggle-bar');
  const liveBtn = txt('button',`mode-btn${state.mode!=='import'&&state.sourceType==='live'?' active':''}`, '● Live chat');
  const importBtn = txt('button',`mode-btn${state.mode==='import'?' active':''}`, '↑ Import');
  liveBtn.onclick = () => {
    state.mode = 'live';
    if (state.sourceType !== 'live') {
      // Go back to live — clear import
      state.messages=[]; state.analysis=null; state.sourceType='live';
    }
    render();
  };
  importBtn.onclick = () => { state.mode = 'import'; render(); };
  importToggle.appendChild(liveBtn);
  importToggle.appendChild(importBtn);
  sidebar.appendChild(importToggle);

  // ── Import mode ──
  if (state.mode === 'import') {
    sidebar.appendChild(renderImport(setImportedConversation));
    root.appendChild(sidebar);
    return;
  }

  // ── Results mode ──
  if (state.messages.length===0) {
    const empty = div('empty-state');
    const emptyImg = document.createElement('img');
    emptyImg.src = chrome.runtime.getURL('icon48.png');
    emptyImg.className = 'empty-icon-img';
    empty.appendChild(emptyImg);
    empty.appendChild(txt('p','empty-title','No conversation detected'));
    empty.appendChild(txt('p','empty-body','Open a ChatGPT conversation and the analysis will appear here. Or use Import to paste in any AI chat.'));
    ['Baseline established from first 3 AI responses','Emotional drift: agreement & friction shifts','Epistemic drift: certainty & framing signals','Style drift: register & emoji adoption','Convergence: user uptake of AI framing'].forEach(t => {
      const row = div('check-row');
      row.appendChild(txt('span','check-icon','○'));
      row.appendChild(txt('span','',t));
      empty.appendChild(row);
    });
    sidebar.appendChild(empty);
  } else {
    const nav = el('nav','tab-nav');
    const TAB_LABELS = { overview: 'Summary', timeline: 'Timeline', signals: 'Details' };
    ['overview','timeline','signals'].forEach(t => {
      const btn = txt('button',`tab-btn${state.tab===t?' active':''}`, TAB_LABELS[t] || t);
      btn.onclick = () => { state.tab=t; render(); };
      nav.appendChild(btn);
    });
    sidebar.appendChild(nav);
    const body = div('sidebar-body');
    if (state.analysis) {
      if (state.tab==='overview') body.appendChild(renderOverview(state.analysis));
      if (state.tab==='timeline') body.appendChild(renderTimeline(state.analysis));
      if (state.tab==='signals')  body.appendChild(renderSignals(state.analysis));
    } else {
      body.appendChild(txt('p','empty-tab','Waiting for the first response...'));
    }
    sidebar.appendChild(body);
  }

  root.appendChild(sidebar);
}

// ═══════════════════════════════════════════════════════════════════════════
// MESSAGE LISTENER (live chat from content script)
// ═══════════════════════════════════════════════════════════════════════════

window.addEventListener('message', (event) => {
  if (event.data?.source !== 'ttaw-content') return;
  if (event.data.type === 'CONVERSATION_UPDATE' && state.mode !== 'import' && state.sourceType === 'live') {
    const incoming = (event.data.messages || []).map((m, i) => normalizeMessage(m, i, 'live'));
    const convId = event.data.conversationId || 'default';
    // Skip no-op updates (MutationObserver noise)
    if (incoming.length === state.messages.length && convId === state.conversationId) return;
    // Clear cache when conversation switches
    if (convId !== state.conversationId) _analyzeCache.delete(state.conversationId || 'default');
    state.messages = incoming;
    state.conversationId = convId;
    state.analysis = incoming.length > 0 ? analyze(incoming, convId) : null;
    state.lastUpdated = new Date();
    render();
  }
});

render();
window.parent.postMessage({ source:'ttaw-sidebar', type:'SIDEBAR_READY' }, '*');
