// ----------------------------------------------------------------------------
// Cfinder — the question flow that narrows down what to watch tonight.
// Every answer maps to something TMDb's /discover endpoint actually
// supports (see services/cfinder.js's buildDiscoverParams) — nothing here
// is decorative. Where TMDb genuinely can't express an answer (TV runtime
// filtering, "avoid sad endings"), that's called out explicitly rather than
// silently doing nothing.
// ----------------------------------------------------------------------------

export const CFINDER_STEPS = [
  {
    key: 'mediaType',
    question: 'Movie or TV show?',
    type: 'single',
    options: [
      { value: 'movie', label: 'Movie', icon: 'Film' },
      { value: 'tv', label: 'TV Show', icon: 'Tv' },
    ],
  },
  {
    key: 'mood',
    question: "What's the mood tonight?",
    type: 'single',
    options: [
      { value: 'funny', label: 'Funny', icon: 'Laugh' },
      { value: 'intense', label: 'Intense · Thrilling', icon: 'Zap' },
      { value: 'cozy', label: 'Cozy · Comforting', icon: 'Coffee' },
      { value: 'thoughtProvoking', label: 'Thought-provoking', icon: 'Brain' },
      { value: 'scary', label: 'Scary', icon: 'Ghost' },
      { value: 'romantic', label: 'Romantic', icon: 'Heart' },
      { value: 'noThink', label: "Don't make me think", icon: 'Sofa' },
    ],
  },
  {
    key: 'time',
    question: 'How much time do you have?',
    type: 'single',
    // TMDb's /discover/tv has no runtime filter at all (and episode runtime
    // isn't even in the list-response payload for TV), so this only
    // actually narrows results for a Movie pick — see buildDiscoverParams.
    // Still shown for TV so the flow doesn't feel inconsistent, just
    // silently not applied.
    options: [
      { value: 'quick', label: 'Quick (under 90 min)', icon: 'Gauge' },
      { value: 'standard', label: 'Standard (~2 hrs)', icon: 'Clock' },
      { value: 'any', label: "All night, don't care", icon: 'Moon' },
    ],
  },
  {
    key: 'company',
    question: 'Watching with anyone?',
    type: 'single',
    options: [
      { value: 'alone', label: 'Alone', icon: 'User' },
      { value: 'partner', label: 'Partner', icon: 'Heart' },
      { value: 'friends', label: 'Friends', icon: 'Users' },
      { value: 'family', label: 'Family (kids around)', icon: 'Baby' },
    ],
  },
  {
    key: 'discovery',
    question: 'New discovery or comfort vibe?',
    type: 'single',
    options: [
      { value: 'discover', label: 'Surprise me', icon: 'Sparkles' },
      { value: 'comfort', label: 'Something familiar-feeling', icon: 'Heart' },
    ],
  },
  {
    key: 'attention',
    question: 'How much attention can you give it?',
    type: 'single',
    options: [
      { value: 'focused', label: 'Fully focused', icon: 'Eye' },
      { value: 'half', label: "Okay, half-watching", icon: 'EyeOff' },
    ],
  },
  {
    key: 'avoid',
    question: 'Anything to avoid tonight?',
    type: 'single',
    options: [
      { value: 'none', label: "Nothing, I'm good", icon: 'Check' },
      { value: 'violence', label: 'Violence · gore', icon: 'ShieldOff' },
      // No TMDb signal reliably identifies "sad ending" — kept as an
      // option because people expect it, but it currently has no effect
      // on results (see buildDiscoverParams's comment). Better to be
      // honest about that in-app than to fake a filter.
      { value: 'sadEndings', label: 'Sad · heavy endings', icon: 'CloudRain' },
    ],
  },
  {
    key: 'noFranchise',
    question: 'One-and-done, or franchise okay?',
    type: 'single',
    // Movie-only — TMDb's "belongs_to_collection" concept doesn't really
    // apply to TV the same way. Skipped entirely for a TV pick (see
    // CfinderScreen, which filters this step out when mediaType === 'tv').
    movieOnly: true,
    options: [
      { value: false, label: 'Franchise is fine', icon: 'Layers' },
      { value: true, label: 'No sequels/franchises', icon: 'Circle' },
    ],
  },
  {
    key: 'pickCount',
    question: 'How many picks do you want?',
    type: 'slider',
    min: 1,
    max: 15,
    default: 6,
  },
];

// ---- Mood -> TMDb genre ids -------------------------------------------------
// OR'd together (TMDb's `with_genres` pipe syntax) — a mood should widen
// the pool to "any of these," not require every genre to match at once.
// Movie and TV need separate id sets: TMDb's TV genre vocabulary is a
// different (smaller) list than movie's — notably no Horror, Romance, or
// Thriller genre exist for TV at all, so those moods fall back to the
// closest available TV genres rather than an exact match.
export const MOOD_GENRES = {
  funny: { movie: [35], tv: [35] }, // Comedy
  intense: { movie: [53, 28, 80], tv: [10759, 80, 9648] }, // Thriller/Action/Crime -> Action&Adventure/Crime/Mystery
  cozy: { movie: [10751, 35, 10402], tv: [10751, 35] }, // Family/Comedy/Music -> Family/Comedy
  thoughtProvoking: { movie: [18, 99, 36], tv: [18, 99] }, // Drama/Documentary/History -> Drama/Documentary
  scary: { movie: [27, 9648], tv: [9648, 80] }, // Horror/Mystery -> Mystery/Crime (no Horror on TV)
  romantic: { movie: [10749, 35], tv: [18, 35] }, // Romance/Comedy -> Drama/Comedy (no Romance on TV)
  noThink: { movie: [12, 16, 35, 10751], tv: [16, 35, 10751] }, // Adventure/Animation/Comedy/Family
};

// Soft nudge, not a restriction — when half-watching, these genres get
// added to the OR pool alongside the mood's own genres (widens, doesn't
// narrow) since easy-to-follow-without-full-attention content skews this way.
export const HALF_ATTENTION_BOOST_GENRES = { movie: [35, 28, 16], tv: [35, 10759, 16] };

// Family-safe exclusions when watching with kids around.
export const FAMILY_EXCLUDE_GENRES = { movie: [27, 53, 80, 10752], tv: [80] };
// "Avoid violence/gore" exclusions.
export const VIOLENCE_EXCLUDE_GENRES = { movie: [27, 10752], tv: [80] };

// TMDb's `with_genres` is an OR match against a title's FULL genre list —
// a movie tagged Action+Comedy+Romance legitimately matches "with_genres:
// Action" even though it doesn't feel like an intense thriller at all.
// That's the exact mismatch reported: picking "Intense/Thriller" and
// opening a result whose real genre list (shown in Content Detail) reads
// mostly Comedy/Romance. OR-matching alone can't fix that — a title
// either has the tag or it doesn't, TMDb has no "primary genre" concept
// to rank on. What actually helps: also EXCLUDING genres that would
// clearly work against the chosen mood, so a title tagged both
// Thriller AND Comedy gets filtered out rather than slipping through as
// a "thriller" match. Layered on top of (unioned with) the
// family/violence exclusions above, not a replacement for them.
export const MOOD_CONTRADICTING_GENRES = {
  funny: { movie: [27, 10752], tv: [10768] }, // no Horror/War in something "funny"
  intense: { movie: [35, 10751, 10402], tv: [35, 10751] }, // no Comedy/Family/Music in something "intense"
  cozy: { movie: [27, 53, 10752], tv: [9648, 10768] }, // no Horror/Thriller/War in "cozy"
  thoughtProvoking: { movie: [35, 10751], tv: [35, 10751] }, // no Comedy/Family
  scary: { movie: [35, 10751, 10402, 10749], tv: [35, 10751] }, // no Comedy/Family/Music/Romance
  romantic: { movie: [27, 10752], tv: [10768] }, // no Horror/War
  noThink: { movie: [99, 36, 10752], tv: [99] }, // no Documentary/History/War
};

export const RUNTIME_BOUNDS = {
  quick: { lte: 90 },
  standard: { gte: 80, lte: 140 },
  any: null,
};

// Discover ("surprise me") favors a lower vote-count floor with a strong
// quality bar (rating), so results skew toward lesser-known-but-good
// rather than pure mainstream. Comfort favors a high vote-count floor
// (i.e. genuinely well-known) sorted by popularity.
// voteCountGte of 50 was letting near-unknown titles (a few dozen votes)
// into "surprise me" results — raised to 300 so even the "lesser-known"
// side of the pool still has a real audience behind it, not just a
// handful of ratings.
//
// tasteWeight: how much runCfinderSearch's taste-profile score (see
// services/tasteProfile.js) factors into final ranking for this mode, vs.
// straight popularity/quality. Comfort leans hard into "closest to what
// you already love" — that's the whole point of the mode. Discover keeps
// a real but smaller taste pull (a "surprise" that's still your kind of
// thing beats a totally random one) and reserves a small wildcard slice
// (see WILDCARD_SLOTS) so it doesn't just become "comfort mode, but
// sorted differently."
export const DISCOVERY_TUNING = {
  discover: { voteCountGte: 300, sortBy: 'vote_average.desc', voteAverageGte: 6.5, tasteWeight: 0.35 },
  comfort: { voteCountGte: 1000, sortBy: 'popularity.desc', voteAverageGte: null, tasteWeight: 0.75 },
};

// Out of the final pick list, how many slots "discover" mode fills with a
// genuine wildcard — a candidate pulled at random from the wider pool
// (still respecting exclusions/dislikes) rather than ranked in — so
// "surprise me" always has at least a couple of picks that aren't just a
// taste-sorted list under a different name. Comfort mode uses 0: someone
// who explicitly asked for their comfort zone shouldn't get a random one.
export const WILDCARD_SLOTS = { discover: 2, comfort: 0 };

// ---- Genre primacy ----------------------------------------------------------
// MOOD_GENRES (above) is what TMDb's `with_genres` OR-query is built from —
// it has to stay broad because with_genres only tells TMDb "has this genre
// anywhere in its list," never "this is what the title is really about."
// PRIMARY_MOOD_GENRES is the same idea narrowed to just the one or two
// genres that actually define the mood (e.g. "Romantic" cares about Romance
// itself, not Comedy, even though Comedy is a reasonable OR-widen so the
// candidate pool isn't too small). runCfinderSearch uses this to check
// whether a candidate's FIRST-listed genre — the closest thing TMDb's
// genre_ids order gives us to "primary genre," since TMDb has no explicit
// primary-genre field — is actually one of these, and ranks/limits
// accordingly instead of treating every OR-match as equally "romantic."
export const PRIMARY_MOOD_GENRES = {
  funny: { movie: [35], tv: [35] },
  intense: { movie: [53, 28], tv: [10759, 80] },
  cozy: { movie: [10751, 10402], tv: [10751] },
  thoughtProvoking: { movie: [18, 99], tv: [18, 99] },
  scary: { movie: [27], tv: [9648] },
  romantic: { movie: [10749], tv: [18] },
  noThink: { movie: [12, 16], tv: [16] },
};
