// Every experiment starts with its question. `run` is the run that settles it, and the unit tests
// check `right` against what the Java code does in that run.
const yesNo = ['Yes', 'No']
export const questions = {
  power:{ ask:'The power goes out. Did Jo pay?', set:'The bank had written down the whole payment. It hadn’t saved it yet.',
    answers:yesNo, right:'No', run:'tA6000,5' },
  compare:{ ask:'Which one moves money twice?', set:'Jo sends each of them two times, with the same retry key.',
    answers:['Transfer', 'Withdrawal', 'Deposit', 'None'], right:'None', run:'A20000,2' },
  receipts:{ ask:'The receipt says $440. Can Jo spend it?', set:'Jo paid $60, then $400. Then Jo asked for the first receipt again.',
    answers:yesNo, right:'No', run:'6000,40000,A,10000' },
  wallets:{ ask:'Jo was broke. Now there’s money. Does a retry pay?', set:'The bank refused Jo’s $60. Then Sam sent $120, and Jo tried again with the same key.',
    answers:yesNo, right:'No', run:'A6000,12000,1' },
  gateway:{ ask:'“Unavailable.” Will it still pay?', set:'The bank is slow. After 10 seconds, that’s all Jo’s app hears about the $60.',
    answers:yesNo, right:'Yes', run:'Q,12,4,0.11.16' },
  confirm:{ ask:'Jo said yes, then no. Did it pay?', set:'An AI offered to pay the Cafe $60. Jo’s yes got no answer, so a minute later Jo said no.',
    answers:yesNo, right:'Yes', run:'500,y1x,n1' },
  session:{ ask:'One reply gets lost. Is Jo signed out?', set:'The app was renewing Jo’s sign-in, and the new one never arrived.',
    answers:yesNo, right:'Yes', run:'L5px,L6c,L7i,L8p,1' },
  month:{ ask:'Paid at 8 PM on December 31. Which month?', set:'Jo is in Toronto. Where does the Dashboard count it?',
    answers:['December', 'January'], right:'January', run:'America.Toronto,u,x,32.36' },
  spending:{ ask:'$460 left Checking. How much was spent?', set:'$60 went to the Cafe. $400 went to your own Savings.',
    answers:['$60', '$400', '$460'], right:'$60', run:'A40000,B6000,B6000/SCC' },
  retry:{ ask:'New note, same key. What’s on the receipt?', set:'The first payment said Lunch. The retry says Dinner.',
    answers:['Lunch', 'Dinner'], right:'Lunch', run:'6000-A6000-Checking-Cafe-Dinner' },
  closed:{ ask:'Sam closed the account. Does Jo still get a receipt?', set:'Jo paid Sam $60 and the reply got lost. Now Jo tries again with the same key.',
    answers:yesNo, right:'Yes', run:'A6000,6000,2' },
  pages:{ ask:'Jo paid twice. How often does the statement show it?', set:'The second payment landed while Jo turned from page 1 to page 2.',
    answers:['Once', 'Twice'], right:'Once', run:'_6000,1,3' },
  cache:{ ask:'Jo had $500 and paid $60. What does the Dashboard say?', set:'Jo looked before paying, and looks again 30 seconds after. This is the Dashboard from before December 25, 2026.',
    answers:['$440', '$500'], right:'$500', run:'_6000,0.2.3.4.7,1' }
}
