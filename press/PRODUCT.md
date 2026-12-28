# The Retry Machine

## Register

product

## Users

Someone with a phone who has tapped Pay twice on a slow connection. A developer trying to reproduce what that second tap does.

## Product purpose

Give the visitor the controls to a working miniature bank. One switch should answer the question "Did I just pay twice?" Make it possible to follow a single request all the way into a repeatable test of FinanceFlow.

## Voice and design

Playful, mechanical, exact. A curious visitor is leaning over a brightly lit tabletop at a science museum. They should be able to touch the machine before reading a word. Use bold ink on warm yellow, orange enamel, ivory paper and green notes. Each stroke of the press explains one result. The visitor's hand causes it: the key, the plug and the belt are real controls, and the slip has a plain button for each. The receipt must still explain it with motion off.

## Words

At most 40 on the first screen at 1440 by 900, not counting amounts. `tests/machine.spec.js` counts them. One line of small print per screen, with the method and its limits behind How it works. Never drop a limit, move it there. If a screen shows something FinanceFlow doesn't do, say so next to it.

An experiment opens on one question in at most 40 words, answers included, and nothing else. A guess opens its run. Its headline answers the question and one line says why, until the visitor changes something. Then come the examples, with the other settings of a big experiment folded under Change it yourself. A warning that FinanceFlow doesn't work that way is never folded. Never keep score, and always offer Just show me.

## What to avoid

Small labels above headlines, capitals or typewriter type as decoration, arrows after links, anything that moves while nobody touches it. A wall of telemetry, decorative machinery with no connection to the ledger, a sales page, an account signup. No invented traffic or timers pretending to be bank latency.

## Access

Keep the first experiment within thumb reach. Offer a pause button, a still view under reduced motion and keyboard access to each action. Label the outcomes in words as well as color.
