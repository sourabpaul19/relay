// Recognises customers asking to stop (or restart) promotional messages, typed or tapped on a button.
// The whole message has to be about that: "stop promotions" counts, "can I stop by at 5?" doesn't.

const THING =
  "(?:promos?|promotions?|promotional|marketing|offers?|ads?|adverts?|advertisements?|messages?|msgs?|texts?|sms|updates?|broadcasts?|spam)";
const THINGS = `(?:(?:all|the|these|those|this|your|any|more|further|such|of|and) )*${THING}(?: (?:and )?${THING})*`;
const TAIL = "(?: (?:to me|to this number|on this number|from you|on whatsapp|anymore|any more))*";
const VERB = "(?:message|messaging|msg|text|texting|spam|spamming|contact|contacting|disturb|disturbing)";
const NOT = "(?:dont|do not|never)";

const STOP = [
  "stop(?: ?all| it| this)?",
  `(?:stop|end|cancel|no more|no|turn off|block)(?: sending| getting| receiving)?(?: me)? ${THINGS}${TAIL}`,
  `stop ${VERB}(?: me)?${TAIL}`,
  `${NOT} ${VERB} me${TAIL}`,
  `${NOT} send(?: me)? (?:${THINGS}|anything)${TAIL}`,
  `i ${NOT} want(?: to (?:get|receive))? ${THINGS}${TAIL}`,
  "(?:i want to |i would like to |id like to |how (?:do|can) i |can you |let me )?unsubscribe(?: me)?(?: from .+)?",
  "(?:i want to |i would like to |id like to |how (?:do|can) i )?opt ?out(?: of .+| from .+)?",
  "opt me out(?: of .+)?",
  "(?:remove|delete|take) (?:me|my number)(?: off)?(?: (?:from|off)?(?: (?:this|your|the))? ?(?:mailing |broadcast |contact )?list)?",
  // Hindi, in both scripts
  "(?:(?:ye|yeh|sab|apne) )?(?:messages?|msgs?|sms|offers?|promotions?) (?:band (?:karo|kar do|kardo|karen|kijiye)|mat (?:bhejo|bhejna|bhejiye|karo))",
  "(?:मैसेज|मेसेज|संदेश) (?:बंद (?:करो|कर दो|करें|कीजिए)|मत (?:भेजो|भेजना|भेजिए|करो))",
].map((p) => new RegExp(`^${p}$`, "u"));

const START = [
  "start",
  "unstop",
  "(?:re)?subscribe(?: me)?(?: again)?",
  "opt ?in|opt me in",
  `(?:start|resume|restart)(?: sending)?(?: me)? ${THINGS}(?: again)?`,
].map((p) => new RegExp(`^(?:${p})$`, "u"));

const POLITE = "(?:please|pls|plz|kindly|hi|hello|hey|ok|okay|thanks|thank you|thankyou|now|sir|madam|immediately)";

export function optCommand(text: string): "STOP" | "START" | null {
  if (text.length > 200) return null;
  let t = text
    .toLowerCase()
    .replace(/['’`]/g, "") // don't -> dont
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
  for (let before = ""; before !== t; ) {
    before = t;
    t = t.replace(new RegExp(`^${POLITE} `, "u"), "").replace(new RegExp(` ${POLITE}$`, "u"), "");
  }
  if (STOP.some((r) => r.test(t))) return "STOP";
  if (START.some((r) => r.test(t))) return "START";
  return null;
}
