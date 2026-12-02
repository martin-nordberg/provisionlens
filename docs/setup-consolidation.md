
# Issue

Setup screens are confusing:
* Spread over multiple screens in multiple tabs
* Different layout and navigation style for "Setup" tab vs "Building Years / Setup" and "Retiring Years / Setup"
* Complete redundancy between "Building Years / Setup" and "Retiring Years / Setup"
* Some screens are modeless, some have a "Save" button that is too easily forgotten

# Resolution

* Put everything under the one "Setup" tab
* Use the left-navigation style layout from the "Retirement Years / Setup" screen
* Add a level of grouping to the left-nav list:
  - Household
    - Family (formerly Household, excluding "IRMA Lookback")
    - Work
    - Projected Earnings (Just the projected earning from "Earnings")
    - Home
  - Accounting
    - Accounts and categories
    - Role map
    - Vendors
  - Building
    - Paychecks
    - Saving
    - Debts
  - Retiring
    - Earnings History (from Earnings/earnings record; add "IRMA Lookback")
    - Social Security
    - Accounts
    - Inheritances
    - Income
    - Expenses
    - Health Care
    - Assumptions
    - Strategy
  - File
    - File settings
* Get rid of the "Save" buttons for "Accounts and categories"; changes are saved when you navigate away from an account; add a "Reset" button 
* Get rid of the "Save" buttons for "Vendors"; changes are saved when you navigate away from a vendor; add a "Reset" button 
