# How the simulation works

The plan runs year by year from the [[base date]] through both lives, using your budget, pay, savings, goals, taxes and Social Security. [[Monte Carlo]] runs it through thousands of futures, each with its own investment returns, inflation and lifespans, to show the range of outcomes rather than one guess. Goal costs and pay are the same in every future; scenarios cover different choices.

The Console shows the results: the chance of success, the median and range of savings, and the claiming date that leaves the most after tax while meeting the success level you set.

**What the tax model leaves out.** Federal and state tax follow current law for the items a household plan meets most, with these simplifications:

- Capital losses aren’t tracked: no $3,000 a year against ordinary income and no carryforwards. A sale at a loss is taxed as if at no gain.
- There’s no alternative minimum tax. Large incentive stock option exercises, and some itemizers with high state and local taxes, would owe more.
- A widow or widower with a dependent child files as head of household; the two years of qualifying surviving spouse status, with the joint brackets, aren’t modeled.
- Early withdrawals: see [Withdrawal strategy](help:page-setup-strategy) for the rules modeled and the ones that aren’t.
