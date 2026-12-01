# Import a statement

Most banks and card companies let you download transactions as a file. On **Past › Import**:

1. Choose the account the file is for, and the file.
2. OFX and QFX files are read as they are. For a CSV file, match its columns (date, description, amount) once; the mapping is remembered for that account.
3. Check the preview: transactions already in the register are skipped, and each row gets a vendor and an account from your vendors’ match rules.
4. Rows that can’t be matched go to the fallback account you choose and wait in the **Review queue**.
