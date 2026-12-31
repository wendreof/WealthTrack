# Formulas

MVP rules. The Vitest tests are born in phase 2. Phase 1 implements none of them. Money and quantity will be `decimal.js`. Native `number` never enters calculation.

## Weighted average price

Not FIFO.

- Buy: increases quantity and total cost.
- Sell: reduces quantity. Cost removed = average price × quantity sold. Realized profit = net of the sell − that cost. The average price of the remaining shares does not change.
- Dividend, JCP and FII income: income. They change neither quantity nor average price.
- Split: quantity rises by the factor, average price falls by the same factor.
- Reverse split: the inverse.
- Bonus: quantity rises with zero additional cost. If the brokerage statement differs, the user books an adjustment.

## Net worth

Market value of investments + bank balances + other assets − liabilities. Invested value is never added again.

Transfer between own accounts: pair with the same id, outside income, expense and double counting.

## Modified Dietz

Period return with dated contributions and withdrawals. Never present this calculation as TWR.

Phase 3 definition (cost basis — historical prices do not exist yet, so begin/end values are the average-price engine's cost bases and unrealized appreciation is excluded by construction):

- Signed flows, investor -> portfolio positive: buy = +(quantity × price + fees); sell = −(quantity × price − fees); application ≡ buy, redemption ≡ sell (B3 fixed income); dividend/JCP/FII income = −received; standalone fee = +amount (paid in from outside cash); adjustment = −net amount; bonus/split/transfer = 0.
- Gain = end basis − begin basis − Σ flows (identically realized + income − fees).
- Rate = gain / (begin basis + Σ flow × (T − t)/T), T and t in whole days. Null rate when the capital base is not positive or the window is shorter than a day.
- UI labels this an estimate on cost basis.

## CDI

Accumulated daily factor of series 12 over the same window: product of `1 + rate/100`. If a day is missing from the series, the report says the comparison is incomplete. BCB publishes business days only; the implemented completeness rule tolerates normal non-publication gaps (daily: incomplete on >7-day edge gaps or >12-day interior gaps; monthly IPCA: incomplete on a missing leading/interior month, trailing unpublished current month tolerated).

## Fixed income

No market quote. Value = principal corrected by the contracted indexer (CDI, IPCA or fixed) from BCB series. Mark-to-market of government bonds is out of the MVP.
