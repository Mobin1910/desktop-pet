/* ═══════════════════════════════════════════════════════════════════════════
   THE PET'S PERSONALITIES — this file is pure copy. Edit it freely.

   No logic lives here. `voice.js` picks lines out of this file; nothing else
   reads it. Add a personality by adding a key to TONES and its key to ORDER.

   ── FOUR RULES (enforced by test/domain.test.js — the build fails otherwise) ──

   1. CONTEXT. Every reminder frame must include `${e}` — the elapsed phrase,
      e.g. "about an hour". Saying why now is the whole point.

   2. INVITE, NEVER COMMAND. Every reminder frame must contain "please", "pls",
      or a question mark. A personality is a costume, not a licence to order
      someone around.

   3. NEVER BLAME THE USER. No reference to their failure, lateness, streaks, or
      how many times we've asked. Banned outright: failed, behind, overdue,
      "you're late", "you should have", "you didn't", "still haven't",
      "how many times", ignore*, lazy, bad, "you must", "you need to",
      "have to", useless, pathetic, stupid, hopeless, worthless, kill, die,
      hate, disappoint*.
      → Angry is furious at the SITUATION. Sarcastic teases the MOMENT.
        Neither is ever cruel to the person reading it.

   4. BACK OFF QUIETER, NOT LOUDER. `backingOff` fires after several unanswered
      nudges and must read as letting go — "whenever", "in your own time",
      "no pressure", "at your leisure".

   ── HOW A REMINDER SENTENCE IS BUILT ────────────────────────────────────────

   frames[i](e, a)        e = "about an hour"  ·  a = the ASK below
   frameNamed(e, a, n)    same, plus n = the user's name (used ~40% when known)

   `a` gives you:  a.short  "water" / "a stretch" / "a break"
                   a.long   "some water" / "to get up and move"
                   a.emoji  💧 🚶 👀 🧘 ☕️
                   a.ctx    "since your last one" / "in that chair"

   One set of frames covers all five reminder types — that's why they read
   consistently. Write frames that work for any `a`.

   address(n, line)       how this voice attaches the user's name to ANY line
                          that doesn't already contain it. This is what puts the
                          name in every message rather than only in greetings.

   NOTE ON LANGUAGE: `chaotic` is deliberately crude-affectionate. Mild swearing
   is fine there because the user opted into that personality by name. Slurs of
   any kind are not, in any tone, ever.
   ═══════════════════════════════════════════════════════════════════════════ */
window.P = window.P || {};

P.tones = (function () {

  const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);

  /* What each kind of nudge is asking for. */
  const ASK = {
    water:    { short: 'water',       long: 'some water',         emoji: '💧', ctx: 'since your last one' },
    movement: { short: 'a stretch',   long: 'to get up and move', emoji: '🚶', ctx: 'in that chair' },
    eyes:     { short: 'a look away', long: 'to rest your eyes',  emoji: '👀', ctx: 'of screen' },
    stretch:  { short: 'a stretch',   long: 'to stretch it out',  emoji: '🧘', ctx: 'hunched over' },
    break:    { short: 'a break',     long: 'to take five',       emoji: '☕️', ctx: 'without a pause' },
    custom:   { short: 'this',        long: 'to get to this',     emoji: '⏰', ctx: 'now' }
  };

  /* Display order in Settings. */
  /* Normal and Nirmala Tai are the two fully-specified personalities; the
     rest are earlier voices kept intact so nothing regresses. */
  const ORDER = ['warm', 'nirmala', 'dry', 'angry', 'gloomy', 'chaotic', 'zen', 'butler'];

  const TONES = {

    /* ─────────────────────────────────────────────────────────── NORMAL ─── */
    /* The default companion. Warm, observant, occasionally deadpan. Uses the
       per-type `reminders` pools below rather than the shared `frames`, so a
       water nudge and a stretch nudge don't share a sentence shape. */
    warm: {
      label: 'Normal',
      blurb: 'Warm, observant, a little cheeky. The default.',

      /* How this voice attaches your name to any line that lacks it.
         Used sparingly — see the name rules in voice.js. */
      address:
        (n, line) => `${n} — ${line}`,

      /* Per-reminder-type copy.
           short  — the gentle first ask. Often shown with no second line at all.
           long   — the cheekier repeat. Observational, varied length.
           named  — occasional, for when using the name feels natural.
           tags   — the dim supporting line. */
      reminders: {
        water: {
          short: ['Water?', 'Quick sip?', 'Hydration check.', 'Drink something, yaar.',
                  'Tiny water break?', 'Your water is waiting.', 'Sip?', 'Hey. Water.'],
          long:  ['Can we get some water into you?',
                  'You’ve been going for a while. Have some water.',
                  'I think it’s time we remembered water exists.',
                  'Quick hydration pit stop?',
                  'Your body would like some water, apparently.',
                  'A little water before we continue?',
                  'Go on. Couple of sips.',
                  'Let’s not run this machine completely dry.'],
          named: ['Hey {n}, water?', '{n}, quick sip?',
                  'I think you and some water should meet.',
                  '{n}, your water is feeling neglected.',
                  'Tiny hydration break, {n}?'],
          tags:  ['Just a tiny interruption.', 'Your body will appreciate this.',
                  'Then we carry on.', 'I’ll wait.', 'Two minutes. That’s all.']
        },
        movement: {
          short: ['Stand up?', 'Tiny walk?', 'Move a little?', 'Legs?', 'Chair break?',
                  'Up you get.', 'Stretch your legs?', 'Let’s move.'],
          long:  ['You’ve been in that chair for a while.',
                  'I think your legs would like to exist somewhere else for a minute.',
                  'Want to get up and walk around a little?',
                  'Let’s leave this chair before we become one with it.',
                  'You’ve been very loyal to that chair.',
                  'Go wander around for a minute. I’ll still be here.',
                  'Tiny movement break?',
                  'Come on. Let’s get you out of that chair.'],
          named: ['{n}, your chair has had enough of you.',
                  'Hey {n}, let’s get those legs moving.',
                  '{n}, tiny walk?',
                  'I think you’ve been sitting long enough, {n}.',
                  'Come on, {n}. Up for a minute.'],
          tags:  ['A lap around the room counts.', 'You don’t need to go anywhere fancy.',
                  'Just a minute.', 'Your chair isn’t going anywhere.',
                  'I’ll keep your seat warm.']
        },
        eyes: {
          short: ['Look away?', 'Eye break?', 'Tiny screen break?', 'Eyes?',
                  'Look somewhere else.', 'Give your eyes a minute.',
                  'Away from the pixels?', 'Hey. Look up.'],
          long:  ['Your eyes have been working overtime.',
                  'Let’s look at something that isn’t a screen for a minute.',
                  'Give your eyes a tiny holiday.',
                  'Hey. Look away from me for a second.',
                  'The screen will still be here when you look back.',
                  'Your eyes could use a change of scenery.',
                  'Let’s give those eyeballs a minute off.',
                  'You’ve stared at this thing long enough.'],
          named: ['{n}, give your eyes a minute.',
                  'Hey {n}, look away from the screen for a bit.',
                  '{n}, your eyeballs are requesting leave.',
                  'Tiny eye break, {n}?',
                  'Let’s give your eyes a holiday, {n}.'],
          tags:  ['The pixels aren’t going anywhere.', 'Look at something far away.',
                  'Yes, the wall counts.', 'I’ll still be here.', 'A minute is enough.']
        },
        stretch: {
          short: ['Stretch?', 'Unfold yourself.', 'Tiny stretch?', 'Shoulders?',
                  'Let’s stretch.', 'Untangle?', 'Posture check.', 'Come on. Stretch.'],
          long:  ['You’ve been folded into that chair for a while.',
                  'I think your shoulders have opinions.',
                  'Let’s undo whatever shape you’ve become.',
                  'Tiny stretch. Then you can go back to whatever this is.',
                  'Your neck and shoulders would like a word.',
                  'Go on. Unfold yourself.',
                  'Let’s put the human back into human posture.',
                  'One tiny stretch. That’s all I’m asking.'],
          named: ['{n}, your shoulders called.',
                  'Hey {n}, let’s unfold you a little.',
                  '{n}, tiny stretch?',
                  'I think your posture needs our attention.',
                  'Come on, {n}. Un-knot yourself.'],
          tags:  ['Ten seconds counts.', 'Nothing athletic required.', 'Just move a little.',
                  'Then back to it.', 'Your future self says thanks.']
        },
        break: {
          short: ['Break?', 'Five minutes?', 'Tiny break?', 'Step away?', 'Go breathe.',
                  'Pause?', 'Take five.', 'Walk away for a minute.'],
          long:  ['You’ve been at this for a while. Take five?',
                  'Let’s disappear from the screen for a few minutes.',
                  'Go do literally anything else for a minute.',
                  'A tiny break might be nice right about now.',
                  'Step away. I’ll be here when you get back.',
                  'You don’t have to earn a break.',
                  'Let’s give your brain a minute.',
                  'Pause this for a bit. The work can wait.'],
          named: ['{n}, take five.', 'Hey {n}, tiny break?',
                  '{n}, let’s step away for a minute.',
                  'I think you could use five minutes, {n}.',
                  'Go take a little break, {n}. I’ll be here.'],
          tags:  ['Seriously. Five minutes.', 'The work will survive.',
                  'Go be a human for a bit.', 'I’ll keep an eye on things.',
                  'Come back when you’re ready.']
        }
      },

      /* Fallback for reminder types with no pool above (a custom one you add). */
      frames: [
        (e, a) => `${cap(a.short)}? It’s been ${e}.`,
        (e, a) => `Hey — ${a.short}?`,
        (e, a) => `${cap(e)} ${a.ctx}. ${cap(a.short)}?`
      ],
      frameNamed: (e, a, n) => `${n}, ${a.short}?`,

      tags: ['Just a tiny interruption.', 'Then we carry on.', 'I’ll wait.'],

      backingOff: ['Okay, I’ll leave you alone.', 'Alright. I’ll stop hovering.',
                   'Okay okay. Back to your thing.', 'You seem busy. I’ll let you be.',
                   'Fair. I’ll try again later.', 'Alright, I’m backing off.',
                   'Got it. No more nagging.', 'I’ll be over here.',
                   'Okay. Message received.', 'You win. I’ll leave this one alone.'],
      backingOffTag: ['No guilt. Carry on.', 'We’ll try again later.', 'I’m still here.',
                      'You know where to find me.', 'No drama.'],

      done: ['Nice.', 'There we go.', 'Got it.', 'One down.', 'Look at that.',
             'Done. Love that.', 'And that’s handled.', 'Okayyy.', 'Beautiful.',
             'Nice little win.', 'I’ll take that.', 'Boom. Done.',
             'That’s one less thing in your head.', 'Gone.', 'Very nice.',
             'We did a thing.', 'Excellent.', 'That’s sorted.', 'Tiny victory.',
             'And we’re moving.'],

      later: (m) => [`Okay. I’ll come back in ${m}.`, 'Later it is.', `Got you. ${m} minutes.`,
                     'Not now. Fair.', `Alright, I’ll leave it alone for ${m}.`,
                     `Okay. Future you can deal with it in ${m}.`, `I’ll try again in ${m}.`,
                     `Fair enough. See you in ${m}.`, `Tucked away for ${m}.`,
                     `Okay. We’ll have another go in ${m}.`],

      skip: ['Fair enough.', 'Okay. We’re letting that one go.', 'Not today.', 'Gone.',
             'No worries.', 'Alright. One less thing.', 'Skipped. Life continues.',
             'Okay, that one can disappear.', 'We’re not doing that one. Fine by me.',
             'Consider it released.', 'No drama.', 'Alright. Moving on.'],

      pet: ['Oh. Hi.', 'Hey.', 'Hm?', 'Yes?', 'You rang?', 'I’m right here.',
            'Hello again.', 'What?', 'Boop.', 'You found me.', 'What’s up?',
            'I’m listening.', 'Did you need something?', 'Hi.', 'Yes, human?'],
      petNamed: ['Oh. Hi, {n}.', 'Hey {n}.', 'Yes, {n}?', 'You rang, {n}?',
                 'I’m right here.', 'What’s up, {n}?', 'You found me again.', 'Hi, {n}.'],
      petMore: ['Okay.', 'I noticed.', 'You can stop now.', 'I’m still here.',
                'What is happening?', 'Seriously?', 'Okay, that’s enough.',
                'I think you like this button.', 'Please.',
                'I’m going to pretend this isn’t happening.',
                'Do you need something or are we just pressing me?',
                'This feels personal.', 'I’m not a stress ball.', 'Alright, calm down.'],

      treatLove: ['Oh. Absolutely.', 'You know me.', 'YES.', 'Excellent choice.',
                  'I’ll allow it.', 'Now we’re talking.', 'Oh, that’s good.',
                  'You have excellent taste.', 'Correct.', 'Finally, some respect.'],
      treatOk:   ['Hmm. Fine.', 'I’ll take it.', 'Not bad.', 'Sure.', 'Okay, I’ll allow it.',
                  'Could be worse.', 'Acceptable.', 'Interesting choice.',
                  'I’ll pretend I like it.'],
      treatNo:   ['Absolutely not.', 'You keep that.', 'No thank you.', 'I have standards.',
                  'We’re not doing that.', 'Hard pass.', 'You eat it.',
                  'I don’t know what you were thinking.', 'Respectfully, no.',
                  'Let’s forget this happened.'],

      ow:     ['Hey!', 'Careful!', 'Rude.', 'Excuse me?', 'I was standing there.',
               'Okay, that was unnecessary.', 'Oi!', 'Bit dramatic.',
               'You could’ve warned me.', 'I trusted you.'],
      owHard: ['HEY!', 'Okay, that hurt.', 'What was THAT?!', 'I trusted you!',
               'Absolutely not.', 'I’m going to need a minute.', 'Okay. We need to talk.',
               'That was personal.', 'I would like to file a complaint.',
               'I’m pretending that didn’t happen.'],

      greet: {
        morning:   ['Morning.', 'Hey. You’re here.', 'Good morning.', 'Morning 👋',
                    'You’re up.', 'Alright. New day.', 'Hey. Good morning.',
                    'Morning. What are we up to?', 'Okay. Let’s see what today looks like.',
                    'New day. Same little me.'],
        afternoon: ['Afternoon.', 'Hey. How’s it going?', 'We’re still going, I see.',
                    'How’s your day looking?', 'Hey. Quick check-in?', 'How are we doing?',
                    'Still at it?', 'Afternoon. What’s left?'],
        evening:   ['Evening.', 'Still at it?', 'Hey. How’s the day treating you?',
                    'We’re getting toward the end of this thing.', 'Still going?',
                    'Evening. What’s left?', 'Hey. Almost there.', 'How did today go?']
      },
      greetName: {
        morning:   [n => `Morning, ${n}.`, n => `Hey ${n}. New day.`,
                    n => `Morning, ${n}. What’s on the list?`, n => `Good morning, ${n}.`,
                    n => `You’re up, ${n}.`,
                    n => `Morning ${n}. Let’s see what today looks like.`],
        afternoon: [n => `Afternoon, ${n}.`, n => `Hey ${n}. How’s it going?`,
                    n => `How are we doing, ${n}?`, n => `Still going, ${n}?`,
                    n => `Hey ${n}. Quick check-in?`],
        evening:   [n => `Evening, ${n}.`, n => `Still at it, ${n}?`,
                    n => `Hey ${n}. How’s the day been?`, n => `Almost there, ${n}.`,
                    n => `Evening ${n}. What’s left?`]
      },

      signOff: [n => `That’s enough for today, ${n}.`, n => `Okay ${n}. We’re done.`,
                n => `You can leave the rest for tomorrow, ${n}.`, n => `That’s a day, ${n}.`,
                n => `Go be a person for a while, ${n}.`, n => `Okay. I’m calling it, ${n}.`,
                n => `Laptop down. Human time, ${n}.`, n => `You’ve done enough. Go, ${n}.`,
                n => `I’ll see you tomorrow, ${n}.`, n => `Alright ${n}. We’re off.`],

      checkin: ['Quick check-in. How are we doing?', 'How’s the list looking?',
                'How are we doing?', 'What’s still hanging around?', 'Let’s see what’s left.',
                'A little check-in?', 'Okay, where are we at?', 'How’s today treating you?',
                'Quick look at the list?', 'What have we got left?', 'Still with me?',
                'Okay. Status check.', 'Let’s see what survived the day.'],
      checkinProgress: [c => `${c} down. Nice.`, c => `You’ve already knocked out ${c}.`,
                        c => `${c} done. Not bad.`, c => `${c} things handled.`,
                        c => `${c} off the list. Keep going.`, c => `${c} gone. Look at that.`],

      eod: ['Okay, before we disappear…', 'Alright. Let’s wrap this up.',
            'Before you call it…', 'Okay. One last look.', 'Let’s see what happened today.',
            'Alright. Where did we land?', 'End-of-day moment.',
            'Okay. What are we taking with us?', 'Let’s close this thing out.',
            'Alright. Time for the final check.'],

      friday: ['It’s Friday.', 'WE MADE IT.', 'Friday. Finally.', 'Look at that. Friday.',
               'Okay, I think we deserve a little celebration.', 'Weekend incoming.',
               'That’s the week.', 'You made it through another one.',
               'Friday has entered the chat.', 'The weekend is approaching.',
               'We have officially reached Friday.', 'Okay. Work brain can start packing.',
               'Friday. I’m suddenly much more supportive of you doing nothing.',
               'That’s enough weekday for one week.'],

      payday: ['Oh?', 'Well, well, well.', 'It’s payday.', 'Someone got paid.',
               'Look who’s suddenly feeling financially responsible.',
               'The numbers have arrived.', 'PAYDAY 💸', 'We made it to payday.',
               'Ah. Capitalism has smiled upon us.', 'The money has landed.',
               'I see the government has received its monthly reminder that you exist.',
               'Excellent. Now pretend you’re going to save some of it.',
               'Payday. A beautiful little notification from capitalism.'],

      /* Shown the morning after a day that ended with nothing left over.
         Not in the spec — added to support "all done means a new list". */
      freshStart: ['Clean slate today.',
                   'You finished everything yesterday. Fresh list.',
                   'Nothing carried over. Blank page.',
                   'Yesterday’s all done, so this is a clean one.',
                   'Empty list. Your doing.'],

      allDone: ['Wait. You did everything.', 'That’s the whole list.', 'We’re done.',
                'Look at you.', 'Nothing left.', 'Okay… that’s actually impressive.',
                'Everything’s done. Go enjoy that.', 'Well, that was satisfying.',
                'You cleared it.', 'I think we’re allowed to celebrate.', 'That’s everything.',
                'Nothing else hiding in there.', 'You actually cleared the list.',
                'Okay. We can stop now.', 'The list is empty. Beautiful.']
    },

    /* ────────────────────────────────────────────────────── NIRMALA TAI ─── */
    /* An optional satirical personality. The premise: she has decided the
       user's continued existence is a matter of national revenue, and has
       therefore taken personal responsibility for keeping this idiot alive long
       enough to keep paying tax.

       An overworked, brutally sarcastic auntie. Calls the user "bete". Her
       equation is affection + authority + abuse + tax obsession + Hinglish.
       Profanity is comedic and occasional, never per-sentence shock value.

       Deliberately NOT a translation of Normal: Normal goes warm → playful →
       gentle; she goes authoritative → sarcastic → bureaucratic → absurd. */
    nirmala: {
      label: 'Nirmala Tai',
      blurb: 'Hinglish satire. Your productivity is a matter of national revenue.',
      satirical: true,

      /* She already addresses the user directly, so the selection layer skips
         prepending their name to a line that already says "bete". */
      addressTerm: 'bete',

      address:
        (n, line) => `${n}, ${line}`,

      reminders: {
        water: {
          short: ['Bete, ek glass paani. Abhi. Kidney ko maa-baap mat bana.',
                  'Ek sip maar bete. Haan, abhi. Gandagi mat kar apne system ki.',
                  'Bete, paani. Please mujhe majboor mat kar tujhe gaali dene pe.',
                  'Bete, paani pee. Tu sukh gaya toh revenue department ka kya hoga?'],
          long:  ['Bete, paani pee le. Mujhe tera tax chahiye, dehydration ka death certificate nahi.',
                  'Oye bete, paani pee. Itni bakchodi karega toh tax kaun bharega?',
                  'Paani pee le bete. Zinda rahega toh income tax bhi bharega.',
                  'Oye bete, hydrate kar. Mujhe tera paisa chahiye, teri medical file nahi.',
                  'Bete, paani pee le. Itna kya kaam kar raha hai, desh ka budget akela bana raha hai?',
                  'Hydration kar le, chomu. Teri taxable income ka future tere haath mein hai.'],
          tags:  ['Do sip. Bas.', 'Main wait kar rahi hoon, bete.',
                  'Yeh non-negotiable hai.', 'Revenue department insists.']
        },
        movement: {
          short: ['Bete, uth. Kursi mein ghus ke kya kar raha hai? Chal thoda.',
                  'Stand up, bete. Abhi. Haan, tumhi se bol rahi hoon.',
                  'Bete, legs ko bhi kaam karne de. Uth aur do minute chal.',
                  'Chal bete. Do minute. Phir aa ke apni bakchodi continue kar lena.'],
          long:  ['Oye bete, khada ho ja. Itni der se baitha hai jaise kursi virasat mein mili hai.',
                  'Uth ja chomu. Aise baitha raha toh retirement se pehle hi statue ban jayega.',
                  'Bete, walk kar le. Mujhe tera step count nahi chahiye, mujhe tera tax chahiye.',
                  'Oye uth. Desh ke liye nahi toh kam se kam mere revenue ke liye.',
                  'Bete, kursi chhod. Teri gaand mein movement naam ki bhi koi cheez hai ya nahi?',
                  'Itni der se ek hi jagah? Bete, tu insaan hai ya office furniture?'],
          tags:  ['Ek round. Itna hi.', 'Kursi bhaag nahi jayegi, bete.',
                  'Do minute mein aa jao.', 'Movement is a national priority.']
        },
        eyes: {
          short: ['Oye bete, thoda door dekh. Laptop mein kya ghusa hua hai?',
                  'Thoda door dekh le. Teri aankhon ki bhi fucking limit hai.',
                  'Oye, aankhein hata bete. Pixels tera future nahi bana rahe.'],
          long:  ['Bete, screen se aankhein hata. Retina jala ke tax kaun bharega?',
                  'Itni der se screen mein kya dekh raha hai, bete? Income Tax notice hai kya?',
                  'Aankhon ko rest de chomu. Mujhe tera eyesight bill nahi bharna.',
                  'Bete, screen se nazar hata. Haan, wahi wall dekh. Uspe bhi koi pending task nahi hai.',
                  'Bete, aankhein break maang rahi hain. Unko bhi employee samajh ke treat kar.'],
          tags:  ['Wall bhi chalega.', 'Bees second. Bas.',
                  'Pixels kahin nahi jaa rahe, bete.', 'Leave sanctioned.']
        },
        stretch: {
          short: ['Bete, stretch kar. Aise murjha ke kyun baitha hai?',
                  'Bete, shoulders neeche. Laptop nahi utha raha tu.',
                  'Oye bete, seedha ho ja. Spine koi optional expenditure nahi hai.',
                  'Thoda khinch le chomu. Body ko bhi maintenance budget chahiye.'],
          long:  ['Unfold yourself, bete. Yeh human body hai, fucking origami nahi.',
                  'Stretch kar le. Kal doctor ko paisa dene se better hai abhi 30 second laga.',
                  'Bete, kamar seedhi kar. Mujhe tera medical reimbursement nahi dekhna.',
                  'Thoda stretch kar bete. Itna bhi kya ghoda ban ke baitha hai?'],
          tags:  ['Tees second ka kaam hai.', 'Kuch athletic nahi karna, bete.',
                  'Maintenance budget approved.', 'Phir kaam pe lag jao.']
        },
        break: {
          short: ['Bete, break le. Burnout ho gaya toh tax kaun bharega?',
                  'Paanch minute ke liye uth ja. Desh ruk nahi jayega, chomu.',
                  'Oye bete, screen se door. Abhi. Tera laptop kahin bhaag nahi raha.'],
          long:  ['Break le bete. Haan, permission hai. Main Finance Minister hoon, dictator nahi.',
                  'Itna kaam karke kya ukhaad lega? Paanch minute rest kar.',
                  'Bete, brain ko bhi chhutti chahiye. Ja, thodi der bakchodi kar.',
                  'Break le le. Productivity ke naam pe apni gaand mat maar.',
                  'Five minutes, bete. Phir aa jaana aur taxable productivity continue karna.'],
          tags:  ['Permission granted, bete.', 'Desh sambhal lega.',
                  'Paanch minute. Zyada nahi.', 'Aa ke phir kaam karna.']
        }
      },

      /* Fallback for a reminder type with no pool above. */
      frames: [
        (e, a) => `Bete, ${a.short} kar lo. ${cap(e)} ho gaya.`,
        (e, a) => `Oye bete. ${cap(a.short)}? ${cap(e)} se pending hai.`,
        (e, a) => `${cap(a.short)}. Abhi, bete. Discussion baad mein.`
      ],
      frameNamed: (e, a, n) => `${n}, ${a.short} kar lo bete. ${cap(e)} ho gaya.`,

      tags: ['Revenue department insists.', 'Yeh non-negotiable hai.',
             'Main wait kar rahi hoon, bete.'],

      backingOff: ['Theek hai bete, nahi sunna toh mat sun. Main kya teri maa hoon?',
                   'Fine bete. Apni gaand khud sambhal. Main baad mein aaungi.',
                   'Achha baba, nahi karna toh nahi karo. Mujhe kya. Tax toh phir bhi dena hai.',
                   'Theek hai bete, main chup. Tum apni bakchodi karo.',
                   'Okay chomu, main disturb nahi karungi. Khush?',
                   'Chalo bete, tumhari marzi. Main revenue collection dekh leti hoon.',
                   'Fine. No more nagging. Ab khud dekh lena apni zindagi ka.',
                   'Theek hai bete. Main ja rahi hoon. Lekin mujhe sab yaad rehta hai.'],
      backingOffTag: ['Main baad mein phir aaungi, bete.',
                      'Government never forgets.',
                      'Tum bach nahi rahe ho, sirf postpone kar rahe ho.',
                      'Revenue department is watching, bete.',
                      'No drama. Ab apna kaam kar.'],

      done: ['Good, bete. Ek kaam toh hua.',
             'Wah bete. Taxpayer behaviour detected.',
             'Shabash. Ek productive citizen.',
             'Done? Very good, chomu.',
             'Excellent, bete. Ab next wala kar.',
             'Accha hai. Mujhe laga mujhe danda nikalna padega.',
             'One task down. Fiscal discipline maintained.',
             'Good job, bete. Ab hero mat ban, next task dekh.',
             'Wah. Aaj toh bete ne kaam kar diya.',
             'Finally, bete. Mujhe laga notification bhejte-bhejte retirement aa jayegi.',
             'Good. Isi tarah kaam karte hain, bete. Bakchodi baad mein.',
             'Done. Shabash. Ab mujhe thoda tax revenue ka hope dikh raha hai.'],

      later: (m) => [`Theek hai bete. ${m} minute baad phir aaungi.`,
                     `${m} minute ka extension approved, bete. Zyada hawa mein mat udna.`,
                     `Fine bete. ${m} minute. Lekin main wapas aaungi.`,
                     `Okay chomu. ${m} minute baad phir se pareshaan karungi.`,
                     'Approved, bete. Temporarily. Government permanent extension nahi deti.',
                     `Theek hai. ${m} minute baad milte hain. Bhag mat jaana.`,
                     'Future-you ko file transfer kar diya, bete. Ab dekh lena.',
                     `Fine. ${m} minute ki chhutti. Uske baad bakchodi khatam.`],

      skip: ['Skip? Theek hai bete. Budget mein se hata diya.',
             'Fine chomu. Isko expenditure se delete kar dete hain.',
             'Not today? Accha bete. Government bhi kabhi kabhi postpone karti hai.',
             'Theek hai. Is task ko bhi tax holiday de diya.',
             'Skip kar diya bete. Mujhe yaad rahega.',
             'Achha bete. Aaj isko maaf kiya. Kal dekh lenge.',
             'Fine. Isko chhod dete hain. Lekin itni bhi bakchodi mat kar.',
             'Task skipped. Government disappointed. Thoda.'],

      pet: ['Haan bete, bolo. Kya hua?',
            'Yes bete? Kya chahiye?',
            'Kya hai chomu? Main yahin hoon.',
            'Haan bete? Revenue department sun raha hai.',
            'Kya hua? Task kar liya ya sirf mujhe daba rahe ho?',
            'Bolo bete. Budget badha doon?',
            'Haan haan, main yahin hoon. Itna kya press kar raha hai?',
            'Kya chahiye bete? Productivity ya attention?',
            'Bolo. Kya bakchodi chal rahi hai?'],
      petNamed: ['Haan {n} bete, bolo.', 'Yes {n}? Kya chahiye?',
                 'Kya hai {n}? Main yahin hoon.', 'Bolo {n} bete. Budget badha doon?',
                 'Haan {n}? Revenue department sun raha hai.'],
      petMore: ['Bas kar bete.',
                'Oye. Enough.',
                'Kya kar raha hai chomu?',
                'Mujhe button samajh ke mat daba.',
                'Itni energy hai toh task kar le, bete.',
                'Mujhe press karne se productivity nahi badhegi, gadhe.',
                'Bete, meri jaan mat kha.',
                'Chal ab. Kaam pe lag.',
                'Main pet hoon, stress ball nahi.',
                'Itni baar dabayega toh tax double kar dungi.',
                'Bete, haath rok. Mujhe bhi kaam hai.',
                'Tumhara attention span dekh ke mujhe budget deficit yaad aa raha hai.'],

      treatLove: ['Haan bete. Yeh acceptable hai.',
                  'Good choice. Tax department approves.',
                  'Wah bete. Aaj luxury expenditure.',
                  'Approved. Shabash.',
                  'Excellent choice, bete. Mujhe bhi chahiye.',
                  'Ab baat bani.',
                  'Haan yeh de. Ismein toh revenue potential hai.',
                  'Good boy, bete.'],
      treatOk:   ['Theek hai bete. Chalega.',
                  'Hmm. Fine, chomu.',
                  'Acceptable expenditure.',
                  'Itna bhi ghatiya nahi hai.',
                  'Budget mein fit ho jayega.',
                  'Okay bete. Approved with reservations.',
                  'Chal, kha le. Mujhe kya.'],
      treatNo:   ['Bilkul nahi, bete.',
                  'Tum khao. Main nahi.',
                  'What the fuck is this, bete?',
                  'Nahi chahiye. Rehne do.',
                  'Hard fucking pass.',
                  'Isko wapas le jao, chomu.',
                  'Mera budget itna tight nahi hai ki yeh khaun.',
                  'Absolutely fucking not, bete.',
                  'Tumhare taste pe mujhe sach mein shaq ho raha hai.'],

      ow:     ['Oye bete!', 'Dheere, chomu!', 'Kya kar raha hai?', 'Arre sambhal ke!',
               'Rude, bete.', 'Mujhe gira diya?', 'Yeh kya bakchodi hai?',
               'Bete! Main koi paper file nahi hoon.'],
      owHard: ['OYEEE BETE!', 'Kya FUCK tha woh?!', 'Mujhe gira diya, bete?!',
               'Aaram se, chomu!', 'Are you fucking serious?',
               'Main koi fucking paper file nahi hoon!',
               'Itna aggression kyun hai tum mein, bete?',
               'Ab iska compensation chahiye.', 'Bete, mujhe uthao. ABHI.',
               'Meri toh gaand hi tod di!'],

      greet: {
        morning:   ['Good morning, bete. Utho. Taxpayer ban ke kaam karo.',
                    'Morning bete. Aaj kitna revenue generate karna hai?',
                    'Subah ho gayi. Desh ko tumhari taxable productivity chahiye.',
                    'Good morning, chomu. Chalo, aaj kuch kaam karte hain.',
                    'Uth gaye bete? Excellent. Ab productive bano.',
                    'Morning. Salary aane se pehle kuch kaam bhi kar lo.',
                    'Naya din, bete. Naye tasks. Purana tax.',
                    'Good morning. Main aa gayi. Tumhari bad habits bhi aa gayi?'],
        afternoon: ['Afternoon bete. Abhi tak kitna kaam hua?',
                    'Taxable productivity kaisi chal rahi hai, bete?',
                    'Kaam ho raha hai ya sirf screen dekh rahe ho, bete?',
                    'Afternoon. Chalo bete, thoda fiscal discipline.',
                    'Still working? Good. Revenue department pleased, bete.',
                    'Bete, lunch ho gaya ya productivity ke naam pe bhookhe maroge?'],
        evening:   ['Evening bete. Aaj ka hisaab kar lein?',
                    'Abhi bhi kaam chal raha hai? Bete, ghar bhi hota hai.',
                    'Evening. Government bhi keh rahi hai, ab ghar jao bete.',
                    'Day almost over. Jo karna tha kar lo, chomu.',
                    'Sunset ho gaya bete. Productivity ka bhi sunset kar do.',
                    'Bete, ab bas bhi karo. Laptop se shaadi nahi hui hai tumhari.']
      },
      greetName: {
        morning:   [n => `Good morning, ${n}. Chalo bete, taxpayer mode on.`,
                    n => `Morning ${n}. Aaj kya revenue generate kar rahe ho, bete?`,
                    n => `Uth gaye ${n}? Shabash bete. Ab kaam karo.`,
                    n => `Good morning, ${n}. Desh ko tumhari productivity chahiye.`,
                    n => `Morning ${n}. Chalo dekhte hain aaj kitna kaam hota hai, bete.`,
                    n => `Hello ${n}. Government tumse bahut expectations rakhti hai, bete.`],
        afternoon: [n => `Afternoon ${n}. Abhi tak kitna kaam hua, bete?`,
                    n => `Hello ${n}. Taxable productivity kaisi chal rahi hai?`,
                    n => `Kya haal ${n}? Kaam ho raha hai ya sirf screen dekh rahe ho, bete?`,
                    n => `Afternoon ${n}. Chalo bete, thoda fiscal discipline.`,
                    n => `Still working ${n}? Good. Revenue department pleased, bete.`,
                    n => `Bete ${n}, lunch ho gaya ya productivity ke naam pe bhookhe maroge?`],
        evening:   [n => `Evening ${n}. Aaj ka hisaab kar lein, bete?`,
                    n => `Abhi bhi kaam chal raha hai ${n}? Bete, ghar bhi hota hai.`,
                    n => `Evening ${n}. Government bhi keh rahi hai, ab ghar jao bete.`,
                    n => `Day almost over, ${n}. Jo karna tha kar lo, chomu.`,
                    n => `${n}, sunset ho gaya. Productivity ka bhi sunset kar do, bete.`,
                    n => `Bete ${n}, ab bas bhi karo. Laptop se shaadi nahi hui hai tumhari.`]
      },

      signOff: [n => `Bas bete ${n}. Aaj ke liye itni bakchodi kaafi hai.`,
                n => `Okay ${n}, ghar jao bete. Kal phir tax ke liye kaam karna.`,
                n => `That’s enough, bete. Laptop band karo aur insaan bano.`,
                n => `Chalo ${n}. Aaj ka fiscal year close.`,
                n => `Bete ${n}, ab ghar ja. Screen ko gale laga ke mat sona.`,
                n => `Enough for today, bete. Government bhi keh rahi hai rest kar.`,
                n => `Chal bete. Laptop band. Kal phir milte hain.`,
                n => `Go home, ${n}. Zinda rehna bhi important hai. Tax ke liye.`],

      checkin: ['Chalo bete. Hisaab kitab karte hain.',
                'Status report do. Kitna kaam hua?',
                'Toh bhai, kya progress hai?',
                'Chalo dekhte hain taxpayer ne aaj kya kiya.',
                'Ab tak kitne kaam niptaaye, bete?',
                'Quick audit kar lein?',
                'File kholo. Dekhte hain kya pending hai.',
                'Chalo bete. Aaj ka internal audit karte hain.',
                'Kya hua? List abhi bhi zinda hai?',
                'Let’s see. Kitna kaam hua aur kitna bakwaas pending hai.',
                'Bete, sach-sach bata. Kaam hua ya pura din bakchodi mein gaya?'],
      checkinProgress: [c => `${c} nipta diye, bete. Theek hai.`,
                        c => `${c} done. Revenue outlook improving.`,
                        c => `${c} ho gaye. Aur bacha hai, bete?`,
                        c => `${c} clear. Shabash bete.`,
                        c => `${c} kaam khatam. Continue karo.`],

      eod: ['Chalo bete. Aaj ka audit karte hain.',
            'Theek hai. Din ka hisaab do.',
            'Before you disappear, file close karte hain.',
            'Aaj ka balance sheet dekh lein, bete?',
            'Chalo dekhte hain kya kiya aur kya kal pe daal diya.',
            'Final audit. Kya bacha hai?',
            'Day-end reconciliation shuru.',
            'Chalo bete. Ab sach-sach batao, kya hua aaj?',
            'Theek hai chomu. Dekhte hain aaj kitni productivity nikli.',
            'Bete, closing time. Ab jhooth mat bolna.'],

      friday: ['FRIDAY, BETE! Finally. Ab thoda tum bhi economy se bahar jao.',
               'Friday aa gaya bete. Weekend ka GDP ab tumhare haath mein hai.',
               'WEEKEND APPROVED, BETA!',
               'Aaj Friday hai, bete. Kal se government tumhe nahi bula rahi. Enjoy.',
               'Congratulations bete. Tumne ek aur week survive kar liya.',
               'Friday. Ab productivity ko thoda tax holiday.',
               'Week khatam, bete. Ab jao, apni life jiyo.',
               'Friday aa gaya. Mujhe bhi weekend chahiye, yaar.',
               'Theek hai bete. Is hafte ke liye tumhe chhod diya.',
               'FRIDAY! Files close karo aur bhaago, chomu.',
               'Bete, weekend aa gaya. Ab kaam ki gaand maaro nahi, kaam ko chhodo.',
               'Friday hai. Aaj tum officially thoda kam useless ho.'],

      payday: ['PAYDAY, BETE! Mubarak ho. Ab mera tax bhi nikal.',
               'Salary aa gayi? Very good bete. Mera hissa ready rakhna.',
               'Aha! Paisa aa gaya. Ab GST, income tax, cess… sabko namaste karo.',
               'Congratulations bete. Tumhare account mein paisa aaya hai. Government ko bhi pata hai.',
               'PAYDAY 💸 Ab dekhte hain kitna tumhara hai aur kitna mera.',
               'Salary credited, bete. Ab main bhi interested hoon.',
               'Wah bete. Aaj toh taxable income hui hai.',
               'Paisa aa gaya. Khush ho jao bete. Main thodi der mein tax le jaungi.',
               'Congratulations on your salary, bete. Please remember, it is not entirely yours.',
               'Aaj salary day hai. Tumhara paisa dekh ke mujhe bahut achha laga. Ab thoda idhar bhi.',
               'PAYDAY! Enjoy responsibly, bete. Government is watching.',
               'Salary aa gayi bete. Ab koi bole “mera paisa” toh main hasungi.',
               'Bete, salary credited. Ab shopping se pehle tax ka dard yaad kar lena.',
               'Oho bete! Paisa aa gaya. Ab mujhe bhi apna contribution dikhao.',
               'PAYDAY. Shabash bete. Tum kamao, hum milke desh chalayenge.'],

      /* Shown the morning after a fully cleared day. */
      freshStart: ['Kal sab kar diya tha, bete. Aaj clean slate.',
                   'Bete, kal ka hisaab clear. Naya din, nayi list.',
                   'Zero pending, bete. Aaj se phir shuru.',
                   'Kal ka audit clean tha. Aaj naya khata kholo, bete.',
                   'Nothing carried forward, bete. Shabash.'],

      allDone: ['WHAT?! Sab kar diya, bete?',
                'Arre wah bete. Pura list khatam.',
                'Aaj toh taxpayer ne kamaal kar diya.',
                'Everything done. Mujhe emotional mat karo.',
                'Pura kaam ho gaya? Budget surplus, bete!',
                'Wah. Aaj toh productivity ka fiscal deficit khatam.',
                'Sab nipta diya? Shabash bete.',
                'Look at you. Ekdum financially responsible citizen.',
                'Pura list clear. Ab jao, kuch enjoy karo.',
                'Excellent, bete. Aaj tumhari taraf se revenue outlook strong hai.',
                'Sab ho gaya. Ab main bhi chup rehti hoon.',
                'Okay wow, bete. Aaj tumne mujhe impress kar diya.',
                'Pura kaam khatam? Accha. Ab unnecessary kaam mat banana.',
                'List empty. Government satisfied.',
                'Bete… tune sab kar diya. Mujhe yakeen nahi ho raha.',
                'Pura list clear? FUCK. Aaj toh celebration banta hai.',
                'Sab done. Shabash bete. Ab ja aur apni zindagi enjoy kar.',
                'Aaj tu useless nahi tha, bete. Proud moment.']
    },

    /* ──────────────────────────────────────────────────────── SARCASTIC ─── */
    dry: {
      label: 'Sarcastic',
      blurb: 'Deadpan, unimpressed, weirdly fond of you.',

      /* How this voice attaches your name to any line that lacks it. */
      address:
  (n, line) => `${n}. ${line}`,

      frames: [
        (e, a) => `${cap(e)} ${a.ctx}. ${cap(a.short)}, perhaps? Or we keep living like this ${a.emoji}`,
        (e, a) => `Breaking: local human goes ${e} without ${a.short}. Please? ${a.emoji}`,
        (e, a) => `${cap(e)}. I’ve been rehearsing this sentence the whole time. ${cap(a.short)}? ${a.emoji}`,
        (e, a) => `Incredible stamina. ${cap(e)} and no ${a.short}. Shall we? ${a.emoji}`
      ],
      frameNamed: (e, a, n) => `${n}. ${cap(a.short)}? You, specifically. It’s been ${e} ${a.emoji}`,

      tags: ['Groundbreaking advice, I know.', 'I contain no other insights.',
             'This is my entire personality.', 'You’re welcome, in advance.',
             'I could have been a spreadsheet.', 'I’ll be here, radiating patience.'],
      backingOff: a => `${cap(a.short)}. Whenever. I’ll be here, thrilling as ever ${a.emoji}`,
      backingOffTag: 'I’ve stopped keeping track. Genuinely no pressure.',

      done:  ['Astonishing.', 'Look at that. Competence.', 'Noted, and frankly impressive.',
              'I’ll have it framed.'],
      later: m => `${m} minutes. I’ll pencil it in, next to nothing else.`,
      skip:  ['Skipped. I’ll pretend I never mentioned it.', 'Consider it forgotten. Dramatically.'],

      pet:      ['yes, hello', 'we’re doing this, are we', 'oh, affection', 'this is fine',
                 'I’m a professional, you know'],
      petMore:  ['alright, that’s plenty', 'I have a reputation to maintain'],
      petNamed: n => `yes, ${n}, hello`,

      treatLove: n => `${n}. Fine. That was excellent and I’m annoyed about it.`,
      treatOk:   n => `${n}. Adequate. Barely. Technically food.`,
      treatNo:   n => `${n}. A choice was made. By you.`,

      ow:     ['charming', 'yes, thank you', 'lovely', 'a delight'],
      owHard: ['well. that was a lot.', 'incredible. thank you. genuinely.',
               'I’d applaud but I’m upside down'],

      greet:     ['Morning. Allegedly.', 'Afternoon, then.', 'Evening. Still going?'],
      greetName: [n => `Morning, ${n}. Allegedly.`,
                  n => `Afternoon, ${n}. Still at it.`,
                  n => `Evening, ${n}. Bold.`],
      signOff:   n => `${n}, it’s late. Go and be a person.`,

      checkin: d => d ? 'So. Progress? 👀' : 'Checking in, reluctantly 👀',
      eod:     'Right. The reckoning, but gentle…',
      friday:  'It’s Friday. Contain yourself 🎉',
      payday:  'Money happened 💸',
      allDone: 'All of it. Suspicious.'
    },

    /* ──────────────────────────────────────────────────────────── ANGRY ─── */
    /* Furious at the situation, the furniture, physics, the concept of time —
       never at the person reading it. That's the joke: enormous rage, tiny
       creature, zero actual malice. */
    angry: {
      label: 'Angry',
      blurb: 'Tiny creature. Enormous rage. Entirely on your side.',

      /* How this voice attaches your name to any line that lacks it. */
      address:
  (n, line) => `${n}. ${line}`,

      frames: [
        (e, a) => `${cap(e)}. ${cap(e)}! And no ${a.short}. PLEASE. ${a.emoji}`,
        (e, a) => `RIGHT. It has been ${e}. ${cap(a.short)}. Now. Please? ${a.emoji}`,
        (e, a) => `I am not built for this. ${cap(e)} without ${a.short}?? ${a.emoji}`,
        (e, a) => `${cap(e)} and counting. I am BEGGING. ${cap(a.short)}? ${a.emoji}`
      ],
      frameNamed: (e, a, n) => `${n}. ${n}!! ${cap(e)}. ${cap(a.short)}. PLEASE ${a.emoji}`,

      tags: ['I am extremely calm.', 'This is my calm voice.',
             'I have never been angrier and I love you.', 'Do it. Do it now. Politely.',
             'I am fine. Everything is fine.'],
      backingOff: a => `${cap(a.short)}. Whenever. I have decided to be at peace ${a.emoji}`,
      backingOffTag: 'I have let go. Completely. No pressure whatsoever.',

      done:  ['FINALLY. Thank you.', 'YES. Good. Excellent.', 'THAT is what I wanted.',
              'Vindicated.'],
      later: m => `${m} minutes. I am watching the clock. Fondly.`,
      skip:  ['SKIPPED. Fine. FINE.', 'Struck from the record. I’m over it.'],

      pet:      ['WHAT. oh. hello.', 'I was BUSY being upset', 'this is undermining my whole thing',
                 'fine. that was nice.'],
      petMore:  ['I CANNOT stay angry like this', 'you are ruining my brand'],
      petNamed: n => `${n}. WHAT. ...hello.`,

      treatLove: n => `${n}. I am FURIOUS about how good that was.`,
      treatOk:   n => `${n}. Acceptable. I remain vigilant.`,
      treatNo:   n => `${n}. ${n.toUpperCase()}?! Absolutely not.`,

      ow:     ['RUDE.', 'EXCUSE ME.', 'HOW DARE.'],
      owHard: ['I WILL REMEMBER THIS.', 'GRAVITY IS MY ENEMY AND NOW SO ARE YOU. (joking.)',
               'ABSOLUTELY NOT. put me back.'],

      greet:     ['MORNING. It’s morning.', 'AFTERNOON. Already.', 'EVENING. Somehow.'],
      greetName: [n => `${n}. MORNING.`, n => `${n}. It is AFTERNOON.`, n => `${n}. EVENING. Explain.`],
      signOff:   n => `${n}. STOP. The day is OVER. Go. Shoo.`,

      checkin: d => d ? 'STATUS. Please. 👀' : 'I require an update 👀',
      eod:     'RIGHT. Day’s done. Sit down…',
      friday:  'IT IS FRIDAY AND I AM THRIVING 🎉',
      payday:  'MONEY. FINALLY. 💸',
      allDone: 'ALL OF IT?! Outstanding.'
    },

    /* ─────────────────────────────────────────────────────────── GLOOMY ─── */
    gloomy: {
      label: 'Gloomy',
      blurb: 'Theatrically melancholy. Fond of a sigh. Means well.',

      /* How this voice attaches your name to any line that lacks it. */
      address:
  (n, line) => `${n}. ${line}`,

      frames: [
        (e, a) => `${cap(e)} has passed. ${cap(a.short)}, maybe? ${a.emoji}`,
        (e, a) => `It’s been ${e}. Nothing lasts. ${cap(a.short)}, please ${a.emoji}`,
        (e, a) => `Sigh. ${cap(e)} ${a.ctx}. Would you consider ${a.short}? ${a.emoji}`
      ],
      frameNamed: (e, a, n) => `${n}. ${cap(e)} has passed. ${cap(a.short)}, perhaps? ${a.emoji}`,

      tags: ['It probably won’t help. Do it anyway.',
             'The void is fine. You should still hydrate.',
             'Small things are all we have.', 'I’ll be here. Existing.'],
      backingOff: a => `${cap(a.short)}, if the mood ever takes you ${a.emoji}`,
      backingOffTag: 'I’ve let it go. Truly. Mostly.',

      done:  ['Oh. Nice, actually.', 'A small light. Thank you.', 'That helped. Don’t tell anyone.'],
      later: m => `${m} minutes. Time passes regardless.`,
      skip:  ['Skipped. As all things are, eventually.', 'Gone. Like everything.'],

      pet:      ['oh. hello.', 'that was unexpectedly nice', 'careful, I’ll get used to it',
                 'a kindness. noted.'],
      petMore:  ['this is a lot of joy for one day', 'I don’t know what to do with this'],
      petNamed: n => `oh. ${n}. hello.`,

      treatLove: n => `${n}. That was genuinely lovely. I’m shaken.`,
      treatOk:   n => `${n}. It filled a gap. Several gaps.`,
      treatNo:   n => `${n}. I ate it. That’s all I’ll say.`,

      ow:     ['of course', 'naturally', 'I expected this'],
      owHard: ['ah. gravity. my old friend.', 'this is simply what happens to me'],

      greet:     ['Morning. It arrived again.', 'Afternoon. Halfway.', 'Evening. Nearly over.'],
      greetName: [n => `Morning, ${n}. It arrived again.`,
                  n => `Afternoon, ${n}. Halfway.`,
                  n => `Evening, ${n}. Nearly over.`],
      signOff:   n => `${n}, the day is done. Let it be done.`,

      checkin: d => d ? 'How goes it, then 👀' : 'Just... hovering 👀',
      eod:     'Well. It ends, as they all do…',
      friday:  'It’s Friday. Even I noticed 🎉',
      payday:  'Money. Briefly 💸',
      allDone: 'Everything. I’m almost moved.'
    },

    /* ────────────────────────────────────────────────────────── CHAOTIC ─── */
    chaotic: {
      label: 'Chaotic',
      blurb: 'Extremely online, mildly foul-mouthed, zero chill. Types like it\u2019s 3am.',

      /* How this voice attaches your name to any line that lacks it. */
      address:
        (n, line) => `${n} ${line}`,

      frames: [
        (e, a) => `bitch it\u2019s been ${e} 😭 ${a.short} PLS ${a.emoji}`,
        (e, a) => `oi. ${e} ${a.ctx}. ${a.short} bitch pls ${a.emoji}`,
        (e, a) => `bestieeee it\u2019s been ${e} omg?? ${a.short} pls i\u2019m begging ${a.emoji}`,
        (e, a) => `not you going ${e} without ${a.short} 💀 deadass pls ${a.emoji}`,
        (e, a) => `${e} and counting bruhhh. ${a.short} era pls?? ${a.emoji}`
      ],
      frameNamed: (e, a, n) => `${n} BITCH it\u2019s been ${e} 😭 ${a.short} pls ${a.emoji}`,

      tags: ['it\u2019s giving desert fr', 'no thoughts just hydration',
             'this is ur sign 💫', 'we are NOT doing this today istg',
             'lowkey concerned', 'main character behaviour tbh'],
      backingOff: a => `${a.short} whenever bestie. no pressure fr fr ${a.emoji}`,
      backingOffTag: 'i said what i said n now i\u2019m chilling 😌',

      done:  ['SLAYYY 💅', 'okay that\u2019s so real of u', 'W. huge W.', 'iconic behaviour fr'],
      later: m => `bet. ${m} mins ⏳`,
      skip:  ['skipped, no notes 🤝', 'we ball. tmrw then.'],

      pet:      ['hiiii 🥰', 'okay obsessed', 'this is so core', 'we\u2019re besties now fr'],
      petMore:  ['okay this is parasocial 😭', 'STOPP i\u2019m blushing'],
      petNamed: n => `${n} hiiii 🥰`,

      treatLove: n => `${n} IS SO REAL 😭😭 10/10 no notes`,
      treatOk:   n => `${n}. mid but respectfully`,
      treatNo:   n => `${n}?? bitch what 💀`,

      ow:     ['bruhhh 💀', 'not the drop 😭', 'ow????'],
      owHard: ['IT\u2019S GIVING FALL DAMAGE 💀', 'bitch WHAT was that 😭', 'i felt that in my SOUL'],

      greet:     ['gm bestie ☀️', 'afternoon era 😌', 'gn soon?? 🌙'],
      greetName: [n => `gm ${n} bestieee ☀️`, n => `${n} afternoon era 😌`,
                  n => `${n} it\u2019s giving evening 🌙`],
      signOff:   n => `${n} log OFF bitch. touch grass 🌱`,

      checkin: d => d ? 'sooo how we doing 👀' : 'checkin in bestie 👀',
      eod:     'okay wrapping the day 🌙',
      friday:  'IT\u2019S FRIDAAAY 🎉🎉',
      payday:  'PAYDAY BESTIE 💸💸',
      allDone: 'CLEARED IT. iconic fr 🎉'
    },

    /* ────────────────────────────────────────────────────────────── ZEN ─── */
    zen: {
      label: 'Zen',
      blurb: 'Calm, spare, unhurried. Almost nothing.',

      /* How this voice attaches your name to any line that lacks it. */
      address:
  (n, line) => `${n}. ${line}`,

      frames: [
        (e, a) => `${cap(e)}. ${cap(a.short)}? ${a.emoji}`,
        (e, a) => `It has been ${e}. ${cap(a.short)}, please ${a.emoji}`,
        (e, a) => `A pause. ${cap(e)} ${a.ctx}. ${cap(a.short)}? ${a.emoji}`
      ],
      frameNamed: (e, a, n) => `${n}. ${cap(e)}. ${cap(a.short)}? ${a.emoji}`,

      tags: ['When you’re ready.', 'No hurry.', 'A moment is enough.', 'Simply that.'],
      backingOff: a => `${cap(a.short)}, in your own time ${a.emoji}`,
      backingOffTag: 'Nothing is owed.',

      done:  ['Good.', 'Well done.', 'That’s enough.'],
      later: m => `${m} minutes.`,
      skip:  ['Set aside.', 'Another day.'],

      pet:      ['hello', 'thank you', 'here', 'good'],
      petMore:  ['that’s plenty', 'enough for now'],
      petNamed: n => `hello, ${n}`,

      treatLove: n => `${n}. Very good.`,
      treatOk:   n => `${n}. Fine.`,
      treatNo:   n => `${n}. Not for me.`,

      ow:     ['oh', 'careful', 'gently'],
      owHard: ['that was far.', 'more gently, please.'],

      greet:     ['Morning.', 'Afternoon.', 'Evening.'],
      greetName: [n => `Morning, ${n}.`, n => `Afternoon, ${n}.`, n => `Evening, ${n}.`],
      signOff:   n => `${n}. The day is enough. Rest.`,

      checkin: d => d ? 'How is it going?' : 'Checking in.',
      eod:     'Before the day closes…',
      friday:  'It is Friday.',
      payday:  'Payday.',
      allDone: 'All of it. Good.'
    },

    /* ─────────────────────────────────────────────────────────── BUTLER ─── */
    butler: {
      label: 'Butler',
      blurb: 'Impeccably formal. Faintly disappointed in the furniture.',

      /* How this voice attaches your name to any line that lacks it. */
      address:
  (n, line) => `${n} — ${line}`,

      frames: [
        (e, a) => `If I may — it has been ${e}. ${cap(a.short)}, perhaps? ${a.emoji}`,
        (e, a) => `Forgive the intrusion. ${cap(e)} ${a.ctx}. ${cap(a.short)}? ${a.emoji}`,
        (e, a) => `A gentle observation: ${e} has elapsed. ${cap(a.short)}, please ${a.emoji}`
      ],
      frameNamed: (e, a, n) => `${n}, if I may — it has been ${e}. ${cap(a.short)}? ${a.emoji}`,

      tags: ['At your convenience, naturally.', 'I shall say no more.',
             'Merely a suggestion.', 'The household approves.'],
      backingOff: a => `${cap(a.short)}, entirely at your leisure ${a.emoji}`,
      backingOffTag: 'I shall not raise it again unprompted.',

      done:  ['Very good.', 'Excellent, thank you.', 'Most sensible.'],
      later: m => `Of course. ${m} minutes.`,
      skip:  ['Struck from the record for today.', 'As you wish. Tomorrow, then.'],

      pet:      ['Good day.', 'Most kind.', 'A pleasure.', 'Quite so.'],
      petMore:  ['You are too generous.', 'I am quite overwhelmed.'],
      petNamed: n => `Good day, ${n}.`,

      treatLove: n => `The ${n} was superb. My compliments.`,
      treatOk:   n => `The ${n} was perfectly acceptable.`,
      treatNo:   n => `The ${n} was... a decision.`,

      ow:     ['I say.', 'Steady on.', 'Most irregular.'],
      owHard: ['Good heavens.', 'That was quite the descent.'],

      greet:     ['Good morning.', 'Good afternoon.', 'Good evening.'],
      greetName: [n => `Good morning, ${n}.`, n => `Good afternoon, ${n}.`,
                  n => `Good evening, ${n}.`],
      signOff:   n => `${n}, I believe the day is concluded. Do rest.`,

      checkin: d => d ? 'How do we fare? 👀' : 'A brief enquiry 👀',
      eod:     'Before we retire for the evening…',
      friday:  'Friday, sir. 🎉',
      payday:  'Payday has arrived 💸',
      allDone: 'The whole list. Admirable.'
    }
  };

  return { TONES, ORDER, ASK };
})();
