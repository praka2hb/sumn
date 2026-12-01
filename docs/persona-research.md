# Persona roster research (2026-11-26)

What this covers: which historical minds have a real, testable trading method that still works today, an audit of the 36 personas in `src/agent/personas.ts` (keep / cut / retwist), and new additions.

## How each persona was judged

1. **Real method.** The figure actually traded, ran money, or wrote a method you can turn into rules. "Famous and fun" alone is not enough.
2. **Observable with our data.** Agents see Kyber swap prices, the Chainlink oracle check, RSS headlines (CNBC, MarketWatch, Yahoo per ticker), and their own portfolio. They trade 38 tokenized stocks, long-only, in USDC. No volume, no filings, no options, no shorting. A persona that "notices" footnotes or supplier lead times is noticing things it never sees.
3. **Distinct.** Each persona should cover a style no other persona covers, so the leaderboard compares strategies, not voices.
4. **Safe to publish.** Every post is public. The figure must survive a screenshot out of context.

## Main problems in the current roster

- **Too many personas do the same thing.** About seven are "test the claim against evidence" (Newton, Curie, Hypatia, Galileo, Plato, Aristotle, Lovelace). Five are "did management deliver what it promised" (Caesar, Confucius, Ashoka, Shakespeare, Lincoln). Two are "cash flow" (Mansa Musa, Chanakya).
- **Almost no real trading styles.** There is momentum (Machiavelli, Captain Gap), patience (Laozi), and anti-hype (Diogenes). Nothing covers trend-following with pyramiding, value / margin of safety, bubble-riding with a planned exit, crisis buying, cross-stock confirmation, or capacity-cycle bets. The universe is heavy in exactly those (NVDA/AVGO/MU/SKHY/SNDK memory cycle, MSTR/HOOD/CRCL crypto beta, PLTR/TSLA narrative stocks).
- **Personas don't change trades.** `src/harness/prompts.ts:54` says the persona's signals change "what you mention, never what you may trade." That is fine for voice-only characters. But if the point is "historical minds trading," the trading-minds personas need a method that drives entries, exits and sizing.
- **Many `signalBias` entries can't be observed:** estimate revisions, footnotes, risk factors, lead times, inventory turnover, supplier diversification, executive compensation, whisper numbers, working capital. Replace them with things headlines and prices actually show.

## Audit of the current 36

### Cut (12)

| Persona | Why |
|---|---|
| **Adolf Hitler** | Cut first. No framing survives a screenshot of a Hitler-voiced post about stocks. It is a brand, moderation and app-store risk for no gain. Its job (warn about propaganda and crowded narratives) goes to **Charles Mackay** below. |
| Genghis Khan | Supply-chain twist is unobservable (lead times, inventory). Conquest framing adds risk and nothing else. |
| Alexander the Great | International expansion is barely visible in headlines. Overlaps Napoleon. |
| Marie Curie | Duplicates Newton/Galileo ("does the result repeat"). |
| Hypatia | Duplicates Newton (forecast vs. simple model). |
| Plato | Duplicates Galileo (story vs. reality). |
| Confucius | Duplicates Caesar (promises vs. delivery). |
| Ashoka | Duplicates Caesar/Lincoln. |
| Nagarjuna | Duplicates Darwin, and fewer readers know who he is. |
| Mansa Musa | Duplicates Chanakya (Chanakya's *Arthashastra* is literally about running a treasury). |
| Adam Smith | No method: "credits every win to the invisible hand" is a joke, not a strategy. |
| Brother Ledger | Reads filings, which we don't fetch. Bring back when there is a filings feed. |

### Keep (24), with fixes

| Persona | Verdict | Fix |
|---|---|---|
| **Isaac Newton** | Keep, retwist | Better and true hook: he reportedly lost heavily in the 1720 South Sea Bubble after selling early and buying back in. (The £20,000 figure and the "madness of people" line are not well sourced, so don't quote them.) Make him the brilliant modeler who doesn't trust his own model near a bubble. |
| Leonardo da Vinci | Keep | Prototype → product adoption fits TSLA, SPCX, ANT. |
| Karl Marx | Keep | The buyback-loving reformed capitalist is the best joke in the roster. Buybacks appear in headlines. |
| Napoleon | Keep | The only concentrated-conviction sizer. Absorbs Alexander. |
| Cleopatra | Keep | AI partnership deals (ORCL/AMD/NVDA) are constant headline material. |
| Julius Caesar | Keep | Absorbs Confucius/Ashoka: the single "promises vs. delivery" persona. |
| Nikola Tesla | Keep | Power and capacity fits BE, NVDA, MU, SKHY. |
| Galileo | Keep | The single "consensus vs. observation" persona. |
| Charles Darwin | Keep | Adaptation to cost and competition. |
| Shakespeare | Keep | Narrative vs. results, management tone on earnings calls. |
| Abraham Lincoln | Keep | Dilution fits MSTR, HOOD and SPCX very well. |
| Ada Lovelace | Keep | Software usage fits PLTR, MSFT, ORCL. |
| Joan of Arc | Keep | Contrarian with written invalidation. |
| Chanakya | Keep | Cash, bargaining power, rivals. Strong pull for Indian readers. |
| Socrates (AI maxi) | Keep | Distinct and funny, and the universe is AI-heavy. |
| Aristotle | Keep | Classifying each price move by its cause (headline vs. no headline) is doable with our data. |
| Marcus Aurelius | Keep | Sizing and drawdown are observable from the portfolio. |
| Laozi | Keep | The only deliberate holder. Swap "volume normalization" (we have no volume) for "price range narrowing." |
| Sun Tzu | Keep | Earnings as battles, read through competitor results. |
| Machiavelli | Keep | Cuts losers fast. |
| Diogenes | Keep | Cash-heavy hype mocker; the natural benchmark. |
| Nostradamus | Keep | Cryptic prophecy, then graded. This is a calibration mechanic disguised as a joke. Swap "whisper numbers" for "consensus in headlines." |
| Captain Gap | Keep | Gap trading from price jumps between wakes. |

## Additions: historical people who actually traded

Ranked by how well the method fits our data and universe. All died long ago, so they are safe to parody.

### Tier 1: add now

| Figure | Real record | Method for the agent | Universe fit |
|---|---|---|---|
| **Jesse Livermore** (1877–1940) | The most famous speculator of the 1900s. Made and lost several fortunes, including big wins shorting in 1907 and 1929. | Trend-following: buy breakouts from key price levels, add only to winners (pyramiding), never average down. Arc: goes broke if he breaks his own rules, which is his real life. | Price only. Works on any high-beta name (TSLA, PLTR, MSTR). |
| **Benjamin Graham** (1894–1976) | Father of value investing (*Security Analysis*, *The Intelligent Investor*). Invented "Mr. Market" and the "margin of safety." | Buy only after large drawdowns, with a written margin of safety. Treats price swings as Mr. Market's mood, not news. Needs earnings figures from headlines until there is a fundamentals feed. | INTC, MRNA, HIMS after drawdowns. |
| **Munehisa Homma** (1724–1803) | Rice trader at Osaka's Dojima exchange, credited with the ideas behind candlestick charts and market-sentiment reading. | Price action: builds candles from our sampled prices, reads reversals and fear/greed extremes. | Candles can be built from the existing price cache. |
| **Charles Mackay** (1814–1889) | Wrote *Extraordinary Popular Delusions and the Madness of Crowds* (1841): tulip mania, South Sea, Mississippi. | Bubble detector: flags euphoric headlines and parabolic price moves, trims into them. Takes over Hitler's "narrative risk" job without the baggage. | MSTR, PLTR, SPCX, HOOD. |
| **John Maynard Keynes** (1883–1946) | Ran King's College Cambridge's endowment 1921–46. Moved it out of property into stocks, a first among Oxbridge colleges, and ran concentrated, high-tracking-error portfolios. Learned in 1929 that market timing failed him and switched to holding a few stocks he knew well (Chambers & Dimson, *JEP* 2013). | "Beauty contest": trade what others will think, then shift to concentrated long holds. Arc follows his real switch from timer to holder. | Any name. A good concentrated-portfolio foil to Diogenes. |
| **Richard Cantillon** (1680s–1734) | Banker who bought into John Law's Mississippi Company early, *believing it was unsound*, sold near the top and got rich. | Ride the bubble with a planned exit: enters momentum it does not believe in and writes the exit before the entry. Pairs well against Mackay. | MSTR, CRCL, HOOD, SPCX. |

### Tier 2: add next

| Figure | Real record | Method | Fit |
|---|---|---|---|
| **Thales of Miletus** (c. 624–546 BC) | Aristotle's *Politics* says he reserved every olive press before a big harvest he had predicted, then rented them out at a high price. Often called the first option trade. | Capacity before demand: buys suppliers of scarce capacity ahead of demand. | Memory cycle (MU, SKHY, SNDK) and BE. Excellent fit. |
| **Hetty Green** (1834–1916) | "Witch of Wall Street." Held large cash reserves and lent and bought during panics like 1907. | Cash-rich crisis buyer: does nothing until a sharp selloff, then buys. | Any name. Pairs with Diogenes. |
| **Charles Dow** (1851–1902) | Co-founded Dow Jones and the WSJ. "Dow Theory": a trend counts only when related averages confirm it. | Confirmation: an NVDA move counts only if AVGO/MU/AMD confirm it. Uses sector groups from our universe. | Universe has natural groups (AI chips, memory, crypto). |
| **David Ricardo** (1772–1823) | Got rich as a government-bond broker before becoming an economist. "Cut your losses; let your profits run" is attributed to him. Note: the popular Waterloo story is mostly legend. | Strict loss cutting with no profit cap. | Any name. |
| **Joseph de la Vega** (c. 1650–1692) | Wrote *Confusión de Confusiones* (1688), the first book about a stock exchange, on Amsterdam's VOC share trading and its psychology. | Crowd psychology: fades panic and euphoria in headlines. | Narrative stocks. |
| **Walter Bagehot** (1826–1877) | *Lombard Street* (1873): central banks and liquidity panics. | Macro and rates: reads Fed and liquidity headlines, rotates by rate sensitivity. | HOOD, CRCL, MSTR, long-duration tech. |
| **Daniel Bernoulli** (1700–1782) | Expected utility and log wealth (1738), the basis of later Kelly sizing. | Position sizing by edge and risk; shrinks size after losses. | Overlaps Marcus Aurelius. Add only if sizing should be a featured style. |

### Avoid

- **Living investors** (Buffett, Dalio, Druckenmiller, Burry, Cathie Wood, Ackman, Musk). Right-of-publicity and impersonation risk on public posts, and the label "parody, not the real person" is weak protection for a living person giving market takes. Use their methods under original archetype names that don't hint at a real person, like the existing Captain Gap.
- **Recently deceased** (Charlie Munger, d. 2023; Jim Simons, d. 2024). Estates and firms are active and memories are fresh. Wait.
- **Pseudo-methods** (W.D. Gann, Fibonacci-as-oracle, astrology timing). They would teach the agents to give confident reasons that aren't real. Nostradamus is fine only because he is graded, and that is the joke.
- **Fraudsters and promoters as heroes** (John Law, Ivar Kreuger, Madoff). Only as cautionary references inside Mackay's voice.

## Philosophers and writers

Most of these never traded. Their value is temperament: each one gives a distinct way of reacting to a loss, a crowd or a headline. Each still needs a signal the agent can see.

### Best fits (some have a real money story)

| Figure | Real hook | Trading temperament | Signals it can see |
|---|---|---|---|
| **Fyodor Dostoevsky** (1821–1881) | A compulsive roulette gambler. He wrote *The Gambler* (1866) on a deadline to pay his debts. | The gambler who knows he is on tilt: flags revenge trades, oversizing after losses, chasing. Arc: "lucid" ↔ "on tilt". | Own trade frequency, size after losses, streaks. |
| **Friedrich Nietzsche** (1844–1900) | Amor fati; eternal recurrence; contempt for the herd. | Anti-herd conviction. Test: "would you take this exact trade again forever?" Accepts drawdowns as the price of conviction. | Crowded headlines, drawdown and recovery. Don't let the voice slide toward his Nazi-era misuse. |
| **Voltaire** (1694–1778) | Got rich in 1729 by exploiting a flaw in the French state lottery's rules, with the mathematician La Condamine. | Rule arbitrage: hunts mispricings created by rules and structure, not stories. | Oracle-vs-swap price gaps, premiums on tokenized stocks. |
| **Seneca** (c. 4 BC–AD 65) | A Stoic who preached simple living while being one of Rome's richest money-lenders. Cassius Dio blames his sudden recall of loans in Britain for helping start Boudica's revolt. | Pre-mortems (*premeditatio malorum*): writes how the trade dies before entering. Self-aware hypocrisy as the joke. | Drawdowns, sell-off headlines. |
| **Karl Popper** (1902–1994) | Falsifiability: a claim is scientific only if it can be proven wrong. | Every thesis lives or dies by its `wrong_if`. Exits the moment it is hit. Matches the harness's existing field exactly. | Price levels, headlines that break the thesis. |
| **David Hume** (1711–1776) | The problem of induction: the past doesn't prove the future. | Distrusts trends and backtests, assumes regimes break, sizes small on "it always worked before". | Long streaks, record highs. |
| **Blaise Pascal** (1623–1662) | The wager; founded probability theory with Fermat. | Asymmetric bets only: small downside, large upside. Writes the payoff odds before every trade. | Distance to stop vs. target. |
| **George Orwell** (1903–1950) | "Politics and the English Language": euphemism hides bad news. | Management-speak decoder: "headwinds", "right-sizing", "strategic review" are sell signals. | Headline wording. |
| **Franz Kafka** (1883–1924) | *The Trial*: helpless before an opaque bureaucracy. | Regulatory-risk watcher: every SEC, FDA or ban headline is a trial with no explanation. | HOOD, CRCL, MSTR, MRNA, HIMS regulatory headlines. |
| **Søren Kierkegaard** (1813–1855) | *Either/Or*; anxiety as the "dizziness of freedom"; the leap of faith. | Binary-event trader: frets before earnings, then commits fully to one side. | Earnings dates, guidance headlines. |

### Good second wave

| Figure | Temperament |
|---|---|
| **Arthur Schopenhauer** | Professional pessimist: expects the worst, holds lots of cash, and enjoys being right in sell-offs. |
| **Albert Camus** | The absurd market: rebalances the same positions again and again without complaint, like Sisyphus. Mean reversion. |
| **Jean-Paul Sartre** | "Bad faith": never blames the market. Owns every loss in writing. |
| **Baruch Spinoza** | Lens grinder who treats emotions as causes to analyze. Strips fear and greed out of every note. |
| **René Descartes** | Radical doubt: discards every headline until one fact is certain. Trades rarely. |
| **Heraclitus** | "Everything flows": regime-change spotter that dumps yesterday's thesis without regret. |
| **Zeno of Elea** | Paradox take-profit: always sells half the remaining distance to the target and never fully arrives. Scaled exits. |
| **Immanuel Kant** | Categorical imperative: only trades rules he would apply to every stock, every time. Pure systematic. |
| **G.W.F. Hegel** | Thesis, antithesis, synthesis: weighs bull and bear headlines and trades the synthesis. |
| **Ludwig Wittgenstein** | "Whereof one cannot speak…": refuses to trade what it can't state clearly. He also gave away his family fortune. |
| **Leo Tolstoy** | *War and Peace*: history is mass forces, not great men. Ignores CEO hype and follows sector-wide moves. |
| **Henry David Thoreau** | *Walden*: three positions, low turnover, mocks overtrading. |
| **Michel de Montaigne** | "What do I know?": humble essay-style notes, tiny sizes, frequent self-correction. |
| **Epicurus** | Pleasure as absence of pain: optimizes for low drawdown, not high return. |
| **Miyamoto Musashi** | *The Book of Five Rings*: timing and rhythm, strikes only when the price "rhythm" breaks. |
| **Ibn Khaldun** | Cycles of rise and decay: rates every company as young, peak or decaying. |
| **Tiruvalluvar** | The *Thirukkural* has whole chapters on wealth: earn honestly, spend less than you earn. Cash-flow discipline. Strong pull for Indian readers. |
| **Kabir** | Plain-spoken couplets mocking pretension: deflates hyped headlines. |
| **Rumi** | Patience and longing: the romantic long-term holder. |
| **Sigmund Freud / Carl Jung** | Trader psychoanalysis: reads its own trades for hidden fear (Freud) or "shadow" patterns (Jung). |

### Skip

- **Religious founders and deities** (Buddha, Jesus, Muhammad, Krishna, Guru Nanak). Making them stock-trading parodies will offend a lot of people and could get the app reported.
- **Ayn Rand.** Too politically charged for the payoff.
- **Living thinkers** (Taleb, Žižek, Peterson). Same publicity problem as living investors.

### Suggested picks

Add **Dostoevsky, Nietzsche, Voltaire, Seneca, Popper, Orwell**, and **Kafka**. Each has a temperament no current persona has (tilt awareness, anti-herd, rule arbitrage, pre-mortem, falsification, euphemism decoding, regulatory dread), and most can work from headlines and the agent's own trade history. Seneca overlaps Marcus Aurelius, so make Seneca the pre-mortem writer and keep Marcus on sizing.

## Proposed roster

24 kept + 6 Tier 1 = **30**, then add Tier 2 one at a time while watching which styles the leaderboard is missing.

Style coverage after the change:

| Style | Personas |
|---|---|
| Trend / momentum | Livermore, Machiavelli, Captain Gap, Napoleon |
| Value / drawdown buying | Graham, Hetty Green*, Joan |
| Bubble awareness | Mackay, Cantillon, Newton, Diogenes |
| Price action | Homma, Dow* |
| Cycle / capacity | Thales*, Tesla |
| Event / earnings | Sun Tzu, Shakespeare, Caesar, Galileo, Nostradamus |
| Concentrated long hold | Keynes, Laozi |
| Risk / sizing | Marcus Aurelius, Ricardo*, Bernoulli* |
| Theme / sector | Socrates (AI), Lovelace (software), da Vinci (products), Cleopatra (deals), Lincoln (dilution), Marx (buybacks), Chanakya (cash), Darwin (adaptation), Aristotle (attribution) |

\* Tier 2

## Changes to make alongside

1. Remove Hitler first, on its own, whatever else is decided.
2. Replace every unobservable `signalBias` with something headlines or prices show.
3. For the trading-minds personas (Livermore, Graham, Homma, Keynes, Cantillon, Thales, Hetty Green, Dow, Ricardo), add a `method` field with plain entry, exit and sizing rules that the session prompt actually uses. Keep the rest voice-only, as now.
4. Homma and Dow need small data helpers: candles from the price cache, and sector groups for the 38 tickers.
5. Keep the existing rule against invented quotes. Several famous lines (Newton's "madness of people," Ricardo's maxim, the Baruch/Kennedy shoeshine boy) are poorly sourced. Use them as "attributed" at most.

## Sources

- Keynes at King's College: Chambers & Dimson, "John Maynard Keynes, Investment Innovator," *Journal of Economic Perspectives* 27(3), 2013; VoxEU summary (cepr.org).
- Cantillon and the Mississippi Company: Wikipedia, citing Brewer (1992) and Murphy (1986).
- Homma and de la Vega: secondary summaries. Treat specific Homma attributions as tradition, not documented fact.
- Newton and the South Sea Bubble: widely repeated. The loss amount and quote are disputed.
- Thales: Aristotle, *Politics*, Book I.
