# Feature checklist (reference review: 31 Dec 2026)

Features are listed in our own words. Design, naming and wording stay ours.

Status: [ ] not yet compared, [~] page exists, detail comparison pending, [x] done and verified.

| Status | Area | Sub-sections / capabilities to compare |
|---|---|---|
| [~] | Dashboard | index strip, balance/invested/P&L cards, recent orders with where each came from and last price for shares and contracts, portfolios, share movers; top gainers and losers for shares or NIFTY and BANKNIFTY options, no futures or SENSEX; contract orders show no day change |
| [~] | Markets | shares and NIFTY / BANKNIFTY contracts views; contract list has futures plus calls and puts 5 strikes each side of the money, type filters, strike search, lot sizes, ticket with stop-loss and target; checked in the browser on a temporary database with the market closed, so no contract fill was seen there; no last price or change columns; BSE and commodity (MCX) contracts not available |
| [~] | Option chain | indices and F&O stocks, expiry, 5 to 20 strikes, spot/ATM/PCR/max pain, strike or CE/PE filter, chart link, ticket with lots, MIS/NRML and editable stop-loss and target; checked in the browser with the market closed, so no option fill was seen there; NIFTYNXT50 and BSE indices not offered; symbols the data source does not know still get a model-derived chain; each NSE contract has a premium chart for the latest session at 1m, 5m and 15m, built from the prices NSE samples every few seconds, without volume or earlier days |
| [~] | Performance | period, strategy and one or all portfolios; net, gross, charges, today, week, win rate, profit factor, expectancy, drawdown, best and worst, holding time; running P&L curve; results by week, entry time, exit reason and strategy; winners, losers and recent trades; checked in the browser on seeded trades; CSV/Excel download not tried; no open mark-to-market, R multiple or per-strategy capital |
| [~] | Holdings | new page: balance, invested, total and today's P&L; add funds; overview, open (sell all), closed and waiting (cancel) tabs; checked in the browser on seeded data with the market closed, so a sell was not completed there; no market sentiment panel, partial sell or exposure by source |
| [~] | Tips | paste text, read side, symbol, strike, expiry, stop and targets; live price check, sizing by amount, market or limit order, inbox of placed and saved tips, results of pasted tips; an option tip was placed and sold in the browser on a temporary database; no Telegram channel connection, automatic following, or reading text from a screenshot |
| [~] | Orders | waiting limit orders, open stop/target levels, closed trades with period totals, all orders incl. cancelled, source filter, CSV/Excel export, one or all portfolios; stop-loss and target of an open position can be changed or cleared |
| [~] | Radar | desk with open and today's closed auto trades, pipeline monitor, AI vs tips vs manual results, saved limits and instrument choice; auto buys can wait for manual approval per portfolio; a capital cap and a stop-all-buying switch; no waiting-for-price mode, server auto-trade can be switched on per portfolio (off by default), otherwise auto buying runs only while Paper Trading is open |
| [~] | Index option engine | NIFTY and BANKNIFTY desk with lots, stop and target, latest scan, this desk's open and closed trades and win rate, fixed rules; no automatic entry, waiting area, settings or SENSEX |
| [~] | Breakout and range-move desk | NIFTY and BANKNIFTY signals from closed 5-minute bars, three legs sized from a budget, scan log, history by strategy; no automatic entry, approval queue, end-of-day exit, move-to-cost, daily loss limit, backtest or SENSEX |
| [~] | Multi-strategy options | capital pool, per-strategy on/off, manual/auto |
| [~] | Charts | stocks and indices with search, five ranges, 1m to 1d, candles/Heikin-Ashi/line/area, EMA, VWAP, Supertrend, RSI, MACD, 20-bar levels, drawn price levels, readings with stop and target, paper order ticket with holding and exit; no future candles, option candles only for the latest session (see Option chain), no trendline or Fibonacci tools, 3m bars or forming bar |
| [~] | Long-term picks | F&O stocks ranked on up to three years of daily prices, filters, stock sheet, SIP calculator, paper buy and own holdings and P&L; no company fundamentals, fair value, price targets, market-cap bands, news inside the page, track record of past picks or settings |
| [x] | Reports | scanner rejections stored with their levels and replayed on later daily candles: by day, scan and gate, each rejection, CSV and Markdown. No scheduled run or ZTH/ComeBack rejections |
| [x] | Portfolios | create with starting cash, rename, switch; each card shows value, total P&L, invested and today's P&L at current prices; delete an empty portfolio (never the last one), its orders are kept |
| [x] | Alerts | Telegram, web and phone push, pop-up and chime, three switches, test alert; paper stop, target and limit fills now reach the alert list. No email channel |
| [~] | Live trading | kill switch and limits saved on the server and enforced on order submit; readiness checks, order check, recorded orders. No order is sent to a broker; daily loss limit not checked; no live holdings |
| [ ] | Settings: connections | Telegram alert link and price source shown. No broker login (Upstox or Angel One), daily approval or Telegram app keys; broker consent records are labelled as not linked |
| [~] | Settings: trading | brokerage, slippage, depository charge and starting cash are saved settings (unit tested; DP and starting cash not tried in a browser); intraday (MIS) brokerage is separate (chosen per order on Markets, elsewhere the default product); partial fills by share of daily volume (market share orders; not tried in a browser); market hours stay fixed at exchange hours |
| [~] | Settings: preferences | default product (Markets), confirm before order (7 order screens; option chain and trade desk have their own), sound (new notification chime); checked in the browser on a temporary database |
| [~] | Global | sandbox/live switch, portfolio selector, activity log with filters (orders, alerts, scans, rejections), unread count on the bell, account menu, install app; checked in the browser on a temporary database; scan entries are kept only until the server restarts; the LIVE switch only opens the Live & Safety page |

## Next
1. Compare each page in detail.
2. Compare each remaining page in detail.
