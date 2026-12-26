export interface LessonSeed {
  id: string;
  title: string;
  minutes: number;
  body: string[];
  quiz?: { question: string; options: string[]; answerIndex: number };
}
export interface CourseSeed {
  id: string;
  title: string;
  level: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';
  description: string;
  lessons: LessonSeed[];
}

/** Educational content only; not investment advice. */
export const COURSES: CourseSeed[] = [
  {
    id: 'stock-basics',
    title: 'Stock market basics',
    level: 'BEGINNER',
    description: 'How shares, exchanges and orders work, in plain language.',
    lessons: [
      {
        id: 'sb-1',
        title: 'What is a share?',
        minutes: 4,
        body: [
          'A share is a small ownership slice of a company. If a company has 1 crore shares and you own 100, you own one hundred-thousandth of it.',
          'Share prices move with demand and supply, which depend on the company\'s earnings, its growth outlook and overall market mood.',
          'You can earn from a share in two ways: the price rising over time (capital gain) and dividends the company may pay out of its profits. Neither is guaranteed.',
        ],
        quiz: { question: 'Which of these is a way to earn from owning a share?', options: ['A guaranteed monthly interest', 'Dividends and price appreciation', 'A fixed return set by SEBI'], answerIndex: 1 },
      },
      {
        id: 'sb-2',
        title: 'Exchanges, Nifty and Sensex',
        minutes: 5,
        body: [
          'In India, shares trade on exchanges such as NSE and BSE. Trading in the cash market runs Monday to Friday, 9:15 AM to 3:30 PM IST.',
          'Nifty 50 tracks 50 large NSE companies; Sensex tracks 30 large BSE companies. They are used as a quick read of how the broad market is doing.',
          'An index going up does not mean every stock is up; "market breadth" (advances vs declines) shows how widespread a move is.',
        ],
        quiz: { question: 'What does market breadth tell you?', options: ['How many stocks are rising vs falling', 'The exact price of Nifty tomorrow', 'How much tax you owe'], answerIndex: 0 },
      },
      {
        id: 'sb-3',
        title: 'Order types: market, limit, stop-loss',
        minutes: 6,
        body: [
          'A market order buys or sells immediately at the best available price. A limit order only executes at your price or better, so it may not execute at all.',
          'A stop-loss order turns into an order once the price touches a trigger you set, helping you cap a loss. In fast markets the final price can be worse than the trigger.',
          'Beginners usually prefer limit orders in thinly traded stocks to avoid paying more than expected.',
        ],
        quiz: { question: 'A limit order guarantees...', options: ['Execution at any price', 'A price no worse than your limit, if it executes', 'A profit'], answerIndex: 1 },
      },
    ],
  },
  {
    id: 'options-101',
    title: 'Options 101',
    level: 'INTERMEDIATE',
    description: 'Calls, puts, open interest and the risks of selling options.',
    lessons: [
      {
        id: 'op-1',
        title: 'Calls and puts',
        minutes: 6,
        body: [
          'A call option gives the buyer the right (not the obligation) to buy the underlying at the strike price before expiry. A put gives the right to sell.',
          'The buyer pays a premium and can lose at most that premium. The seller (writer) receives the premium but can face very large losses.',
          'Most index options in India are cash-settled and expire on a fixed weekday; check the current expiry schedule on the exchange.',
        ],
        quiz: { question: 'The maximum loss of an option BUYER is...', options: ['Unlimited', 'The premium paid', 'Zero'], answerIndex: 1 },
      },
      {
        id: 'op-2',
        title: 'Open interest, PCR and max pain',
        minutes: 7,
        body: [
          'Open interest (OI) is the number of outstanding contracts at a strike. Strikes with heavy put OI are often watched as support; heavy call OI as resistance.',
          'Put-Call Ratio (PCR) is total put OI divided by total call OI. A higher PCR is commonly read as more bullish positioning, though it is only one signal.',
          'Max pain is the strike at which option buyers collectively lose the most (writers pay out the least) at expiry. It is an observation, not a prediction.',
        ],
        quiz: { question: 'PCR is calculated as...', options: ['Call OI / Put OI', 'Put OI / Call OI', 'Premium / Strike'], answerIndex: 1 },
      },
      {
        id: 'op-3',
        title: 'The Greeks in one page',
        minutes: 6,
        body: [
          'Delta: how much the option price moves for a 1-point move in the underlying. Theta: how much value is lost per day as expiry nears. Vega: sensitivity to changes in implied volatility. Gamma: how fast delta itself changes.',
          'Time decay (theta) works against option buyers, especially in the last week before expiry.',
        ],
        quiz: { question: 'Which Greek measures daily time decay?', options: ['Delta', 'Theta', 'Vega'], answerIndex: 1 },
      },
    ],
  },
  {
    id: 'mf-ipo',
    title: 'Mutual funds & IPOs',
    level: 'BEGINNER',
    description: 'Read a fund\'s score and red flags, and understand how an IPO works.',
    lessons: [
      {
        id: 'mf-1',
        title: 'Direct vs regular plans, and expense ratio',
        minutes: 5,
        body: [
          'A direct plan is bought straight from the fund house and has a lower expense ratio than a regular plan, which includes distributor commission.',
          'Expense ratio is the yearly fee charged on your holding. A difference of 1% a year compounds into a large gap over a decade.',
        ],
        quiz: { question: 'Which usually has the lower expense ratio?', options: ['Regular plan', 'Direct plan', 'They are always equal'], answerIndex: 1 },
      },
      {
        id: 'mf-2',
        title: 'Fund red flags',
        minutes: 5,
        body: [
          'Common warning signs: very high expense ratio, a very small fund size, returns lagging the category for years, and frequent fund-manager changes.',
          'A red flag is a reason to investigate, not an automatic sell signal. Compare against the fund\'s category, not against unrelated funds.',
        ],
        quiz: { question: 'A red flag on a fund means...', options: ['Sell immediately', 'Look closer before deciding', 'The fund is guaranteed to fall'], answerIndex: 1 },
      },
      {
        id: 'ipo-1',
        title: 'How an IPO works',
        minutes: 6,
        body: [
          'In an IPO, a company offers shares to the public for the first time within a price band over a few bidding days. You bid in lots, and allotment may be partial or nil if oversubscribed.',
          'Subscription numbers show demand, but listing performance is not guaranteed. Read the offer document (RHP) for the company\'s financials and risks.',
        ],
        quiz: { question: 'If an IPO is heavily oversubscribed, you...', options: ['Always get full allotment', 'May get partial or no allotment', 'Pay a lower price'], answerIndex: 1 },
      },
    ],
  },
];
