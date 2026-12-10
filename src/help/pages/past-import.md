# Import

Bring a bank or card file into an account: OFX and QFX files are read as they are; for CSV, map the columns once and the mapping is remembered. Vendors’ match rules choose accounts; rows that can’t be matched go to the fallback account you pick and wait in the Review queue. A transaction already in the register is skipped, and moved to the bank’s date if you entered it on another day. See [Import a statement](help:importing).
