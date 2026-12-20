// Curated emoji set for business chats. Each entry: "<emoji> <search keywords>".
// Kept small on purpose (no dependency, instant search); covers what SMB teams actually send.
const RAW: Record<string, { icon: string; label: string; list: string }> = {
  smileys: {
    icon: "😀",
    label: "Smileys",
    list: `😀 grin smile happy|😃 smiley happy|😄 smile happy laugh|😁 grin beam|😆 laugh lol|😅 sweat phew|🤣 rofl laugh|😂 joy tears laugh lol|🙂 slight smile|😉 wink|😊 blush smile happy|😇 angel innocent|🥰 love hearts adore|😍 heart eyes love|🤩 star struck wow|😘 kiss|😋 yum tasty delicious|😛 tongue|😜 wink tongue|🤪 crazy zany|🤗 hug|🤭 oops giggle|🤫 shush quiet|🤔 thinking hmm|🤐 zip secret|😐 neutral|😑 expressionless|😶 speechless|😏 smirk|😒 unamused|🙄 eye roll|😬 grimace awkward|😌 relieved calm|😔 pensive sad|😪 sleepy|😴 sleep tired|😷 mask sick|🤒 fever ill|🤕 hurt|🤢 nausea|🥵 hot|🥶 cold freezing|😵 dizzy|🤯 mind blown|🤠 cowboy|🥳 party celebrate birthday|😎 cool sunglasses|🤓 nerd geek|🧐 monocle inspect|😕 confused|😟 worried|🙁 frown sad|😮 wow surprised|😯 hushed|😲 astonished shocked|😳 flushed embarrassed|🥺 pleading please puppy|😢 cry sad tear|😭 sob crying|😱 scream fear|😖 confounded|😣 persevere|😞 disappointed|😓 sweat downcast|😩 weary|😫 tired exhausted|😤 triumph huff|😡 angry rage|😠 mad angry|🤬 swearing cursing|😈 devil|💀 skull dead|💩 poop|🤡 clown|👻 ghost|👽 alien|🤖 robot bot`,
  },
  people: {
    icon: "👋",
    label: "People & gestures",
    list: `👋 wave hello hi bye|🤚 raised back hand|✋ hand stop high five|🖐️ hand fingers|👌 ok perfect|🤌 pinched italian|🤏 pinch small|✌️ victory peace|🤞 fingers crossed luck hope|🤟 love you|🤘 rock|🤙 call me shaka|👈 left point|👉 right point|👆 up point|👇 down point|☝️ index up one|👍 thumbs up yes like ok good|👎 thumbs down no dislike|✊ fist|👊 fist bump punch|👏 clap applause bravo|🙌 raise hands celebrate hooray|👐 open hands|🤲 palms|🤝 handshake deal agreement|🙏 pray please thanks namaste thank you|✍️ write signing|💪 strong flex muscle|👀 eyes look see|🧠 brain smart|👤 person|👥 people team|🧑‍💼 office worker business|👩‍💻 developer laptop|👨‍🍳 chef cook|🧑‍🔧 mechanic repair|💁 info help desk|🙋 raise hand question|🤷 shrug dunno|🤦 facepalm|🙇 bow sorry apology|💃 dance woman|🕺 dance man|👶 baby|👪 family`,
  },
  hearts: {
    icon: "❤️",
    label: "Hearts & symbols",
    list: `❤️ red heart love|🧡 orange heart|💛 yellow heart|💚 green heart|💙 blue heart|💜 purple heart|🖤 black heart|🤍 white heart|🤎 brown heart|💔 broken heart|❣️ heart exclamation|💕 two hearts|💞 revolving hearts|💓 beating heart|💗 growing heart|💖 sparkling heart|💘 cupid arrow|💝 heart gift ribbon|✅ check done yes complete tick|☑️ checkbox|✔️ check mark|❌ cross no wrong cancel|❎ cross box|⚠️ warning caution|⛔ no entry|🚫 prohibited forbidden|❗ exclamation important|❓ question|‼️ double exclamation|⁉️ interrobang|💯 hundred perfect score|🔥 fire hot lit trending|✨ sparkles new shiny|⭐ star rating|🌟 glowing star|💫 dizzy star|⚡ zap fast lightning|💥 boom|💬 speech chat message|💭 thought|🔔 bell notification reminder|🔕 mute|📢 announcement loudspeaker|📣 megaphone promo|🆕 new|🆓 free|🔝 top|🆗 ok|🔴 red circle|🟢 green circle|🟡 yellow circle|🔵 blue circle|➡️ right arrow next|⬅️ left arrow back|⬆️ up arrow|⬇️ down arrow|🔄 refresh repeat|ℹ️ information|™️ trademark|1️⃣ one|2️⃣ two|3️⃣ three|4️⃣ four|5️⃣ five`,
  },
  business: {
    icon: "🎉",
    label: "Celebrate & business",
    list: `🎉 party tada celebrate congratulations|🎊 confetti|🎁 gift present|🎈 balloon|🎂 birthday cake|🍰 cake slice|🧁 cupcake|🎄 christmas tree|🎆 fireworks|🎇 sparkler|🪔 diya diwali lamp|🏆 trophy win award|🥇 gold medal first|🎯 target goal|🛍️ shopping bags|🛒 cart shop|💰 money bag|💵 cash dollar|💳 card payment|🧾 receipt invoice bill|💸 money flying spend|🏷️ tag label price sale discount|🎟️ ticket coupon|📦 package delivery parcel order|🚚 truck delivery shipping|🛵 scooter delivery|🏪 shop store|🏬 department store mall|🏢 office building|🏠 home house|📍 location pin address|🗺️ map|📅 calendar date appointment|🗓️ spiral calendar schedule|⏰ alarm reminder|⏳ hourglass wait|⌛ hourglass done|🕒 clock time|📞 phone call|📱 mobile phone|💻 laptop computer|🖥️ desktop|📧 email|✉️ envelope letter|📩 incoming envelope|📝 memo note|📄 document page|📊 chart stats report|📈 growth up trending|📉 down decline|📌 pushpin|📎 paperclip attachment|🔗 link|🔒 lock secure|🔑 key|🔍 search magnifier|💡 idea bulb tip|🛠️ tools fix|⚙️ settings gear|📷 camera photo|🎥 video camera|🎤 microphone|🎧 headphones support|🎓 graduation course|📚 books`,
  },
  food: {
    icon: "🍕",
    label: "Food & drink",
    list: `☕ coffee|🍵 tea chai|🥤 soft drink|🧃 juice|🍺 beer|🍷 wine|🥂 cheers toast|🍕 pizza|🍔 burger|🍟 fries|🌭 hotdog|🌮 taco|🥪 sandwich|🍜 noodles ramen|🍛 curry|🍚 rice|🍲 stew pot|🥗 salad healthy|🍝 pasta spaghetti|🍣 sushi|🍱 bento|🥘 paella|🍳 egg breakfast|🥞 pancakes|🥐 croissant|🍞 bread|🍩 donut|🍪 cookie|🍫 chocolate|🍬 candy sweet|🍭 lollipop|🍦 ice cream|🍨 dessert|🍎 apple|🍌 banana|🍇 grapes|🍓 strawberry|🍉 watermelon|🥭 mango|🍍 pineapple|🥥 coconut|🥑 avocado|🌶️ chilli spicy|🥕 carrot|🧀 cheese`,
  },
  world: {
    icon: "🌸",
    label: "Nature & travel",
    list: `☀️ sun sunny|🌤️ partly sunny|☁️ cloud|🌧️ rain|⛈️ storm|❄️ snow cold|🌈 rainbow|🌙 moon night|🌍 world earth global|🌸 blossom flower|🌹 rose|🌻 sunflower|🌷 tulip|💐 bouquet flowers|🌿 herb leaf|🍀 clover luck|🌴 palm tree|🌳 tree|🐶 dog puppy|🐱 cat|🦋 butterfly|🐝 bee|✈️ plane travel flight|🚗 car|🚕 taxi cab|🚌 bus|🚆 train|🏖️ beach holiday vacation|⛰️ mountain|🏨 hotel|🏥 hospital clinic|💊 medicine pill|💉 vaccine injection|🏋️ gym fitness workout|🧘 yoga meditation|⚽ football soccer|🏏 cricket|💅 nails beauty salon manicure|💇 haircut salon|💄 lipstick makeup|👗 dress fashion|👕 shirt clothes|👟 shoes sneakers|💍 ring jewellery|👜 handbag`,
  },
};

export type Emoji = { char: string; words: string };
export type EmojiCategory = { id: string; icon: string; label: string; items: Emoji[] };

export const EMOJI_CATEGORIES: EmojiCategory[] = Object.entries(RAW).map(([id, c]) => ({
  id,
  icon: c.icon,
  label: c.label,
  items: c.list.split("|").map((s) => {
    const sp = s.indexOf(" ");
    return { char: s.slice(0, sp), words: s.slice(sp + 1) };
  }),
}));

const ALL = EMOJI_CATEGORIES.flatMap((c) => c.items);

export function searchEmoji(q: string): Emoji[] {
  const terms = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return ALL.filter((e) => terms.every((t) => e.words.split(" ").some((w) => w.startsWith(t))));
}

export function wordsFor(char: string) {
  return ALL.find((e) => e.char === char)?.words.split(" ")[0] ?? "";
}

const RECENT_KEY = "relay-emoji-recent";
export function recentEmoji(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 16) : [];
  } catch {
    return [];
  }
}
export function rememberEmoji(char: string) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([char, ...recentEmoji().filter((c) => c !== char)].slice(0, 16)));
  } catch {
    /* ignore */
  }
}
