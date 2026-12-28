# Retry Machine changelog

## Unreleased

- Guess first. Each experiment opens on its question, such as “The power goes out. Did Jo pay?”, and your answer starts the run that settles it. Share the question to let a friend guess, or share a run as before. Settings fold away under Change it yourself, and the first screen of an experiment went from as many as 163 words to 33 at most (#106).
- You can work the machine by hand now. Pull out the retry key and watch the pile grow, drag the belt to run payments back and forth, or pull the plug and see what a power cut does to that payment. Ten things on a shelf replace the list of questions, and each one comes along to its experiment. The first screen went from 94 words to 40, and how each experiment works sits behind one link. On a computer without a graphics chip the machine draws a lighter picture, so it keeps up with your hand. Shared links show a picture of the machine (#103).
- Every experiment runs the bank's new retry rules. Deposits and withdrawals take a key too, a refusal is final, and a retry gets its receipt even after the account closes. In Timed out, the app asks the bank what happened instead of paying again. Second thoughts shows a refused offer, and Signed out compares today's app with the one before (#97).
- Power cut lets you pull the plug on any line of a payment, up to three times. A cut before the save loses nothing, a cut after it pays without an answer, and a bank that saved line by line would lose the money. Share the run or replay it against a PostgreSQL server that really crashes (#90).
- Second thoughts' examples work again after you visit Signed out (#92).
- Month end moves a payment, its retry and a look at the Dashboard across New Year's Eve in any time zone. The Dashboard files payments by midnight UTC, so a payment at 8:00 PM in Toronto counts in January, and a retry can leave one payment in each month. Share the run or replay it on analytics-service with PostgreSQL (#88).
- Timed out, Cached total and Signed out match FinanceFlow's new Transfer page. Timed out sends one retry key per form and keeps the old double payment as **Before Dec 25**. Cached total is labelled as how the Dashboard worked before December 25, 2026. In Signed out, a lost refresh reply reads as no answer and the next try signs Jo out (#87).
- Second thoughts lets you answer the AI assistant's payment offers while the bank's replies get lost. A no after a yes comes too late, and asking again can pay twice. Share the run or replay it through assistant-service, transaction-service and PostgreSQL (#78).
- Timed out names the gateway when it explains why it turned a payment away (#75).
- Timed out puts FinanceFlow's gateway between Jo and a slow bank. Two taps get the same "unavailable" error, and only one of them paid. Set the delay, the other customers, the taps and the retry key. Share the run or replay it in real time through the gateway, transaction-service and PostgreSQL (#75).
- Signed out lets you write steps for a laptop and a phone and lose a refresh reply. See who gets signed out and which payments went through. Share the run or replay it on auth-service with PostgreSQL (#73).
- Cached total moves Dashboard looks, a lost-reply payment and its retry along the 3-minute Redis summary cache. A stale Total Balance makes Jo pay twice. Share the run or replay it on analytics-service with PostgreSQL and Redis (#71).
- Statement pages reads the transaction history two pages at a time while a retry lands. A new row between the pages repeats a row on page 2 and hides the new payment. Share the run or call the history endpoint on PostgreSQL (#69).
- Closed account shows a retry that fails after the payment went through because the recipient closed the account. Move the retry, change the key, share the run or replay it on PostgreSQL (#67).
- Compare retries runs a transfer, withdrawal and deposit on separate wallets. Share the receipts or save a PostgreSQL test for all three (#65).
- Balance check compares a copied receipt with the wallet, tests a new purchase and exports PostgreSQL assertions for both balances (#63).
- Two wallets lets you move an incoming payment between retries, follow both balances and replay the sequence with two callers on PostgreSQL (#61).
- Track spending separates transfers to your own Savings from Cafe payments. Share the statement or test the balances and monthly spending query on PostgreSQL (#59).
- Edit a retry compares two requests through Java and lets you share the receipts or save a PostgreSQL test for the exact edits (#54).
