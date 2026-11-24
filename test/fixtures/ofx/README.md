# OFX fixtures

Synthetic statements for the OFX/QFX import tests (P3.8). No real data: account numbers are zeros and the
transactions are made up.

- `bank.ofx`: OFX 1.0.2 (SGML) checking statement, four transactions, one with DTUSER and one with a check number.
- `card.qfx`: OFX 2.2 (XML) credit card statement, a charge and a payment.
