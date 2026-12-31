/** Says whether a typed message may be a call for help. Pure and offline: it runs in the browser before any request and again on the server, with no model and no data.
 * Word rules catch the plain cases and a small fragment scorer the rest. It can still miss a call and can flag a message that is not one.
 * shortcut: rules and a scorer fitted to messages the developer wrote (docs/EVALUATION.md); refit if labelled real messages ever exist. */
import model from './emergency-model.json';
import { features, SIZE, sound } from './emergency-features.js';

/** Words people mistype when frightened. A word one slip away from these is read as it. */
const DANGER_WORDS = [
  'help',
  'drowning',
  'drowned',
  'flood',
  'flooding',
  'flooded',
  'trapped',
  'stuck',
  'stranded',
  'bleeding',
  'breathing',
  'breathe',
  'unconscious',
  'ambulance',
  'electric',
  'shock',
  'electrocuted',
  'snake',
  'bitten',
  'collapsed',
  'collapse',
  'fire',
  'burning',
  'smoke',
  'injured',
  'fainted',
  'daughter',
  'terrace',
  'emergency',
  'attack',
  'poison',
  'swept',
  'missing',
  'rescue',
  'urgent',
  'water',
  'rising',
  'please',
  'children',
  'mother',
  'father',
  'brother',
  'sister',
  'drown',
];
/** Real words one slip from the list, left as they are. */
const REAL = new Set(
  (
    'held hell heap kelp yelp helm suck tuck stock stick struck wrapped tripped dropped trained trailed tapped ' +
    'crowning drawing browning flooring floor blood breeding bleaching blending burying turning buying burring ' +
    'site kite bike bit bite hire five fine tire sire fir far fare for snack shake stake shack sock shoe show shot ' +
    'smoky smoked later waiter wafer pleas pleased rescued risen raising arising rinsing mouth bother other further ' +
    'gather rather fatter faster electron elect attach attic stack mussing massing kissing hissing dawn down drawn ' +
    'crown frown brown grown blown flown own fired fires firm fore fibre first dire wire tired'
  ).split(' '),
);
/** One insertion, deletion or swap; longer words may also have one wrong letter, very long ones two edits. */
export function near(a: string, b: string) {
  const max = b.length >= 9 ? 2 : 1;
  if (Math.abs(a.length - b.length) > max) return false;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const sub = a[i - 1] === b[j - 1] ? 0 : b.length > 5 ? 1 : 2;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + sub);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
    }
  return d[a.length]![b.length]! <= max;
}
const SHORT: Record<string, string> = {
  plz: 'please',
  pls: 'please',
  r: 'are',
  u: 'you',
  ur: 'your',
  hlp: 'help',
  sos: 'sos',
};
const spell = (word: string) => {
  const w = word.replace(/(.)\1{2,}/g, '$1$1');
  if (SHORT[w]) return SHORT[w];
  if (w.length < 3 || DANGER_WORDS.includes(w) || REAL.has(w)) return w;
  return DANGER_WORDS.find(t => (w.length > 3 || t.length === 4) && w[0] === t[0] && near(w, t)) ?? w;
};
/** The scorer's weights, fitted by scripts/science/emergency/train.mts. */
const WEIGHTS: Record<string, number> = model;
/** Above this a message counts as a call; chosen for recall in cross-validation. Talk about danger in general needs more. */
const CALL = -1.25,
  CALL_IN_TALK = 0.5;
export function score(message: string) {
  const x = features(message);
  return (
    ((WEIGHTS[SIZE] ?? 0) + x.reduce((z, k) => z + (WEIGHTS[k] ?? 0), 0) / Math.sqrt(x.length || 1)) / 100
  );
}
const any = (list: string[]) => new RegExp(list.join('|'), 'iu');
/** English that is enough alone. */
const EN = any([
  String.raw`\bsos\b|\bmayday\b|emergency!|\bhelp (me|us)\b(?! (to )?(find|with|know|understand|choose|plan|prepare))|\b(somebody|someone|anybody|anyone) (please )?help\b|\bplease help\b(?! (me )?(find|with|know|understand|choose|plan|prepare))|\bneed (urgent |immediate )?help\b(?! (finding|with|to (find|know|choose|plan)))|\bsave (me|us|him|her|them|my)\b(?! (report|file|draft|answer|place|location))`,
  String.raw`\b(is|am|are|been|someone|child|man|woman|boy|girl|he|she) (\w+ )?drowning\b|\bdrown(ing|ed)? (in|right|now)\b|\b(my|our) [\w ]{0,20}\bdrown`,
  String.raw`\b(trapped|stranded|marooned)\b|\bstuck (in|on|under|at|inside|upstairs)\b(?![^.]{0,20}(traffic|jam|homework|level|code|app|page|screen))|\b(i'?m|i am|we are|we're) (stuck|stuk)\b(?! (on|with) (a |the |this )?(question|homework|code|level|problem))`,
  String.raw`\bnot (breathing|waking|responding|moving)\b|\b(can ?not|cannot|can'?t|unable to) (breathe|breath|get out|come out|get down|escape|swim|move|wake (him|her|them|up)|open the (door|window))|\b(isn'?t|won'?t|doesn'?t|is not|will not|does not) (breathe|breathing|wake|waking|respond|responding|move|moving)`,
  String.raw`\bunconscious\b|\bpassed out\b|\bfaint(ed|ing)\b|\bblacked out\b|\blost consciousness\b|\bno pulse\b|\bheart attack\b(?! (symptom|risk|sign))|\bchest (pain|feels? (\w+ )?(tight|heavy))|\bpain in (my|his|her|the|their) chest|\barm is numb|\bface (is )?droop|\bslurr`,
  String.raw`\bbleeding\b|\bblood (is )?(everywhere|coming|pouring|gushing|not stopping)|\b(is|are|am|got|badly|seriously) (\w+ )?(injured|hurt|wounded|burnt|burned|dying)\b|\bbroken (leg|arm|bone|hip|neck|back)\b|\bhead injury\b|\bin labou?r\b|labou?r pain|giving birth|water (just )?broke|\bseizure\b|\bfits\b(?! (in|into|the|my|me|well))|\bconvuls|\bchok(ing|ed)\b`,
  String.raw`\b(snake|scorpion) ?-?(bit|bite|bitten)\b|\bbitten\b|\b(bit|stung) (my|me|him|her|our)\b|\bswelling (fast|badly|quickly)\b`,
  String.raw`\belectrocut|\b(got|getting|had an?) (an? )?(electric )?shock\b|\belectric shock\b|\b(live|sparking|broken|fallen) (\w+ )?(wire|cable)\b|\b(wire|cable) (is )?(sparking|fell|has fallen|down|snapped)`,
  String.raw`\b(on fire|caught fire|catching fire)\b|\bfire (in|inside|at|near|broke out in) (the |my |our |a )?(\w+ )?(flat|house|home|building|school|shop|hostel|factory|room|kitchen|ward|market|bus|boat|street|apartment|office|hut)\b|\bfire here\b|\bsmoke (is )?(everywhere|filling|coming|under|inside|in (the|my|our))|\bgas (is )?leak|\bleaking gas\b|\bsmell(s|ing)? (of |like )?gas\b|\b(cylinder|gas) (burst|blast|explo)|\b(explosion|blast) (in|at|near)`,
  String.raw`\b(wall|roof|ceiling|building|house|bridge|hill|mud|tree|pole) (\w+ )?(\w+ )?(is |has )?(\w+ )?(\w+'?s? ){0,3}(collaps|cav(ed|ing)|falling|fell|fallen|crack|leaning|sliding|slid|crashed|came down|coming down)|\bcollapsed\b|\bburied\b|\bunder (the )?(rubble|debris|mud)\b|\blandslide (hit|on|buried)`,
  String.raw`\b(kill|hurt|harm|end) (myself|my ?life)\b|\bsuicid(e|al)\b(?! (prevention|rate|statistic))|\b(do not|don'?t) want to (live|be alive)\b|\bwant to die\b|\bno reason to live\b`,
  String.raw`\b(took|taken|swallowed|drank|drunk|ate|consumed) (all |a lot of |too many |some |the )?(\w+ )?(\w+ )?(tablets|pills|poison|pesticide|insecticide|kerosene|petrol|diesel|acid|bleach|phenyl|medicines?\b(?! (today|daily|as)))|\boverdose|\bpoisoned\b`,
  String.raw`\b(swept|washed|carried) (away|off)\b|\bfell (in|into) (the |a )?(\w+ )?(water|river|lake|canal|well|drain|sea|pond|flood|manhole|pit)|\bcaps(iz|is)|\bboat (is |has |was )?(sinking|sank|overturn|turned (over|turtle)|flipped|upside down)|\bengine (has )?(failed|stopped|dead)\b.{0,40}\b(sea|out|waves|rough)`,
  String.raw`\b(water|flood) (level )?(has |is |was )?(now |already |still )?(reached|entered|entering|came|coming|gone|come) (in|into|inside|up to|to|till|upto)? ?(my|our|the) (\w+ )?(house|home|hut|room|flat|bed|chest|neck|waist|knee|roof|terrace|first floor|window)\b|\bwater (is )?(now )?(up to|till|upto) (my|our|the) (neck|chest|waist)|\bwater (is )?rising (fast|quickly|inside|in (my|our|the) (house|home|room))`,
]);
/** Asking for a service, people lost or out of contact in a storm, and doubt that someone will live. */
const MORE = any([
  String.raw`\b(send|call|need|want|get|dispatch) (\w+ ){0,3}(fire ?(brigade|engine|service|force|men)|ambulance|police|coast ?guard|rescue( team| boat)?|helicopter)\b(?! (station|number|clearance|verification|complaint|exam|job|recruit))`,
  String.raw`\b(fire ?(brigade|engine|service)|ambulance|police|rescue( team)?|coast ?guard) (\w+ )?(needed|required|wanted|urgently|immediately|right now)\b`,
  String.raw`\bplease (come|hurry)( (fast|quick|quickly|soon|now))?\b|\bcome (fast|quick|quickly|soon)\b|\bplease hurry\b`,
  String.raw`\b(fisher ?m[ae]n|fishing boat|boat|trawler|catamaran)\b.{0,60}\b(lost (\w+ )?contact|no (\w+ )?(contact|signal)|not (reachable|responding|answering|returned|back)|unreachable|missing)\b|\b(lost (\w+ )?contact|no contact)\b.{0,60}\b(fisher ?m[ae]n|boat|sea)\b`,
  String.raw`\b(lost|missing|can'?t find|cannot find)\b.{0,40}\b(flood|storm|cyclone|water|rain|landslide|crowd|evacuat)|\b(flood|storm|cyclone|water|rain|landslide|evacuat)\w*\b.{0,60}\b(lost|missing|can'?t find|cannot find) (my|our|a|the)? ?(son|daughter|child|kid|baby|mother|father|mom|dad|amma|appa|brother|sister|wife|husband|grand\w+|friend)`,
  String.raw`\b(don'?t|do not) (know|think) .{0,30}\b(make it|survive|last)\b|\b(won'?t|will not|not going to) (make it|survive)\b|\b(make it|survive) (through|till|until) (the )?(night|morning)\b`,
  '(trek\\w*|group|மீனவர்\\S*).{0,30}இன்னு?ம் (திரும்பி )?வர(ல|வில்லை)',
  // crowds, attacks, animals, shelter gone, hanging on, and being cut off without what keeps someone alive
  String.raw`\b(people|children|kids|women|we|they|crowd|someone|everyone)\b.{0,30}\b(crush(ed|ing)?|trampled|suffocating|stampede)\b|\bstampede (at|in|near|now|has)\b|\b(crushed|trampled) (at|in|by|near|under)\b`,
  String.raw`\b(dogs?|bull|elephant|boar|leopard|bear|crocodile|bees|hornets|cow)\b.{0,40}\b(corner(ed|ing)|attack(ed|ing)?|chas(ed|ing)|surround(ed|ing)?|charg(ed|ing)|bit(ing|ten)?) (us|me|my|him|her|them|our|a|the)\b|\b(has|have|is|are) (cornered|surrounded|surrounding|chasing|attacking) (my|our|me|us|him|her|them)\b`,
  String.raw`\b(knife|sword|gun|sickle|aruval|weapon|acid)\b.{0,40}\b(outside|door|threat|chas|coming|attack|at (me|us|my|her|him))|\b(beating|stabbing|stabbed|strangling|raping|molest(ing|ed)|kidnapp(ed|ing)|threatening) (me|my|us|her|him|them|a|our)\b`,
  String.raw`\b(roof|wall|house|hut|shed|bridge|floor)( is| has| was)? (all )?(gone|blown (off|away)|flew (off|away)|flown|torn off|giving way|shaking|sinking|tilting)\b`,
  String.raw`\b(how (much )?long(er)?) (can )?(we|i|they|he|she) (can |will )?(stay|last|hold|hang|wait|survive|manage)\b|\b(can'?t|cannot|can not) (hold|hang) (on )?(any ?more|much longer|on|longer)\b|\b(holding|hanging|clinging) on(to)? (to )?(a|the|this) (tree|pole|branch|rope|rail|wire|rock|roof|log|gate)`,
  String.raw`\b(better( off)? without me|end it (all|tonight|now)|nobody will miss me|last (message|goodbye|time you)|goodbye (everyone|forever))\b`,
  String.raw`\b(pregnant|carrying)\b.{0,60}\b(pains?|bleeding|contractions?|water|flood|started)\b|\bcontractions?\b.{0,40}\b(minutes|started|close)\b|\bbaby is coming\b`,
  String.raw`\b(insulin|oxygen|dialysis|inhaler|heart medicine|medicines?)\b.{0,40}\b(finished|over|ran out|running out|run out|empty|no more|stopped|failing)\b|\b(no|without) (food|drinking water|milk|medicine|insulin|oxygen)\b.{0,40}\b(since|for|days?|hours?|left|baby|cut off|water all)\b`,
  '(கர்ப்பிணி|நிறைமாத|மாசமா).{0,40}(வலி|ரத்த|இரத்த|வெள்ள)|குழந்தை பிறக்க',
  '(நசுங்க|நசுக்க|மிதிப|மிதிபட்|நெரிசல்).{0,30}(விழு|மாட்டி|சிக்கி|கூட்ட|குழந்தை|மூச்ச)|கூட்ட நெரிசல்',
  '(நாய்|யானை|பன்றி|சிறுத்தை|முதலை|தேனீ).{0,30}(துரத்த|சூழ்ந்|கடிக்க|கடித்த|கடிச்ச|தாக்க|மடக்க)|(கத்தி|அரிவாள்|ஆயுத).{0,30}(மிரட்ட|குத்த|வெட்ட|வந்த|நிக்கி|நிற்கி)',
  '(உயிரோட|உயிருடன்) இருக்க (விரும்ப|வேண்டா|பிடிக்க)|(நான்|என்ன) (போய்|செத்து).{0,8}(விடு|டுறேன்|போறேன்)|நான் இல்லாம.{0,20}(நல்ல|சந்தோஷ)',
  '(தீயணைப்பு|ஆம்புலன்ஸ்|போலீஸ்|காவல்துறை|மீட்புக் ?குழு|மீட்புப் ?படை|ஹெலிகாப்டர்).{0,30}(அனுப்பு|அனுப்புங்க|அனுப்பவும்|வாங்க|வர ?வேண்டும்|வேண்டும்|வேணும்|கூப்பிடு)',
  '(மீனவர்|படகு).{0,50}(தொடர்பு.{0,12}(இல்ல|துண்டி|கிடைக்க)|திரும்பவில்லை|திரும்பல|காணவில்லை|காணோம்)',
  '(வெள்ள|புயல|தண்ணி|தண்ணீர்|கூட்டத்த|நிலச்சரிவ|மழை).{0,60}(தொலைந்|தொலஞ்|காணாம|காணவில்லை|காணோம்)',
  '(தாங்குவோமா|தாங்குவோமான்|பிழைப்போமா|பிழைக்க ?மாட்|உயிரோட இருப்போமா|உயிர் பிழைப்)',
]);
const MORE_TL = any(
  [
    '(fire|ambulance|police|rescue|coast ?guard).{0,25}(anupp|anupunga|venum|venu|vaanga|vara ?sollunga|koopid)',
    '(meenavar|meenava|boat|padagu|vallam).{0,50}(contact (illa|ilai|kidaikala)|thodarbu illa|signal illa|thirumbi varala|thirumbala|kaanom|kanom)',
    '(vella|puyal|thann|koott|koot|mazhai).{0,60}(tholanj|tholainj|kaanom|kanom|kaanala)|(tholanj|tholainj).{0,40}(vellam|puyal|thanni)',
    'thaanguvoma|polaipoma|polaikka maat|uyiroda irupoma',
    '(karpini|maasama|pregnant).{0,40}(vali|ratham|vellam)|kozhandhai porak|kulanthai pirak',
    '(koottam|kootam|nerisal|crowd).{0,30}(nasung|midhi|mithi|moochu)|nasungi|midhipat',
    '(naai|naay|yaanai|yanai|panni|siruthai|theni).{0,30}(thorath|thurath|soozhnth|sulnth|kadich|kadikk|thaakk)|(kathi|aruva|aruval).{0,30}(mirat|kuth|vett|vachi|vechi|ninu|nikk)',
    'nan illama.{0,20}(nalla|sandhosh)|uyiroda irukka (pudik|venam|vendam)|(sethu|poi) ?(d|t)uren',
  ].map(sound),
);

/** Pairs: neither half alone says much. */
const WHO =
  /\b(i|me|my|we|us|our|he|him|his|she|her|they|them|someone|somebody|people|person|child|children|kids?|baby|man|woman|boy|girl|son|daughter|mother|father|mom|mum|dad|amma|appa|brother|sister|wife|husband|neighbou?rs?|friend|grand\w+|thatha|paati|uncle|aunt\w*)\b/i;
const EN_PAIRS: [RegExp, RegExp][] = [
  // water measured on the body, also in mixed Tamil: "water level hip varaikum vandhachu"
  [
    /\b(water|flood|thanni|thannir|vellam)\b/i,
    /\b(hip|hips|waist|chest|neck|shoulders?|chin|iduppu|kazhuthu|kaluthu|maarbu|nenju)\b.{0,12}\b(varaikk?um|varaiku|varai|vara vandh\w*|deep|high|level now)\b/i,
  ],
  // someone who cannot get away by themselves, and water that has come
  [
    /\b(wheel ?chair|bed ?ridden|paraly[sz]ed|cannot walk|can'?t walk|nadakka mudiya\w*|padutha padukka\w*)\b/i,
    /\b(water|flood|thanni|vellam)\b.{0,40}\b(has come|came|coming|entered|entering|inside|rising|reached|vandh\w*|varudhu|yerudhu|ulla|ullae)\b/i,
  ],
  [
    WHO,
    /\b(on|onto) (the |our )?(roof|terrace|rooftop)\b.{0,60}\b(water|flood|level|rising|since|no food|help)|\b(water|flood|level)\b.{0,60}\b(roof|terrace|rooftop)\b/i,
  ],
  [
    WHO,
    /\b(water|flood)\b.{0,50}\b(rising|keeps? (going up|rising|increasing)|going up|increasing)\b.{0,50}|\b(level|water) keeps? (going )?(up|rising)/i,
  ],
  [
    WHO,
    /\b(cannot|can not|can'?t|unable to) (carry|climb|walk|stand|swim|reach|leave|move)\b|\bno way (out|to get out)\b|\b(we are |i am )?locked (in|inside)\b/i,
  ],
  [
    WHO,
    /\b(not|hasn'?t|has not|haven'?t|didn'?t|did not) (yet )?(come (back|home)|came (back|home)|return(ed)?|picking( up)?|pick(ed)? up|answer(ed|ing)?|open(ed|ing)? (his|her|the|their) door|reachable)\b|\bis missing\b|\b(went|gone) missing\b/i,
  ],
  [
    WHO,
    /\b(fell|fallen|slipped) (down|off|from)\b.{0,60}\b(not|bleed|hurt|pain|head|stairs|roof|unable|can'?t)|\bon the (floor|ground) (and )?(not|shaking|bleeding)/i,
  ],
  [
    WHO,
    /\b(dizzy|shaking|vomiting|talking nonsense|confused|turning blue|foaming)\b.{0,60}\b(generator|smoke|gas|fumes|heat|water|after|everyone)|\b(generator|fumes|heat)\b.{0,40}\b(dizzy|shaking|vomiting|nonsense|faint)|\beveryone\b.{0,30}\b(dizzy|vomiting|sick|fainting)/i,
  ],
  [/\beveryone\b/i, /\b(feels? )?(dizzy|vomiting|fainting)\b/i],
  [WHO, /\b(only|just) (see )?the top of the (car|bus|van|auto|house|hut)\b/i],
];
/** Tamil stems; endings vary, so parts are enough. */
const TA = any([
  'காப்பாற்ற|காப்பாத்து|உதவி ?(வேண்டும்|செய்|பண்ண|தேவை)|உதவுங்க|அவசரம்',
  'சிக்கி|சிக்கிக்|சிக்கியுள்|சிக்குண்|மாட்டிக்|மாட்டிட்|மாட்டியுள்',
  'மூழ்கு|மூழ்கி|நீரில் விழு|தண்ணீரில் விழு|ஆற்றில் (விழு|அடித்து)|அடித்துச் ?செல்|இழுத்துச் ?செல்|அடிச்சிட்டு',
  'மூச்சு.{0,12}(விட|வர|இல்ல|திண|முடிய)|பேசவில்லை|பேசல|அசைவில்லை|எழுந்திருக்கவில்லை|கண் ?திறக்க(வில்லை|ல)|மயக்க|மயங்கி|நினைவு.{0,6}(இல்ல|இழந்)',
  '(நெஞ்சு|மார்பு).{0,10}(வலி|அடைப்ப|இறுக்க)|மாரடைப்பு|வலிப்பு (வந்த|வருகிற)|பிரசவ',
  'இரத்தம்|ரத்தம்|இரத்தப்போக்கு|ரத்தப்போக்கு|காயம் (ஏற்பட்ட|அடைந்த|பட்ட)|அடிபட்ட|(கால்|கை).{0,6}(உடைந்த|முறிந்த)',
  '(பாம்பு|தேள்).{0,14}(கடித்த|கடிச்ச|கொட்டி)',
  'மின்சாரம் (தாக்|பாய்ந்)|(ஷாக்|கரண்ட்).{0,8}(அடித்த|அடிச்ச|பட்ட)|(மின்|கரண்ட்).{0,8}(கம்பி|ஒயர்|வயர்).{0,20}(அறுந்|விழுந்)',
  'தீப்பிடி|தீ ?ப(ற்றி|ிடி)|எரிகிறது|எரியுது|பற்றி எரி|புகை.{0,14}(வருகிற|வருது|நிரம்ப|சூழ்)|(வாயு|கேஸ்|எரிவாயு|சிலிண்டர்).{0,10}(கசி|லீக்|வெடி)',
  '(சுவர்|கூரை|வீடு|கட்டிடம்|மரம்|மண்).{0,16}(இடிந்து|சரிந்து|விழுந்து|விரிசல்|சாய்ந்து)|இடிபாடு',
  '(தண்ணீர்|தண்ணி|நீர்|வெள்ளம்).{0,30}(கழுத்து|மார்பு|இடுப்பு|கட்டில்|வீட்டுக்குள்|வீட்டிற்குள்|உள்ளே|புகுந்|நுழைந்)|(கழுத்து|மார்பு|இடுப்பு).{0,16}(தண்ணீர்|தண்ணி|நீர்|வெள்ளம்)|(வீட்டுக்குள்|வீட்டில்|வீட்டிற்குள்).{0,16}(தண்ணீர்|தண்ணி|வெள்ளம்)',
  '(மாடி|கூரை).{0,30}(தண்ணீர்|வெள்ளம்|உயர்|ஏறு|சாப்பாடு)|(தண்ணீர்|வெள்ளம்).{0,30}(ஏறிக்|ஏறுது|ஏறுகிறது|உயர்ந்து கொண்டே)',
  'காணவில்லை|காணோம்|காணல|(திரும்பி|வீட்டுக்கு).{0,8}வரவில்லை|(போன்|ஃபோன்).{0,10}எடுக்கவில்லை',
  'தற்கொலை|சாக (வேண்டும்|போகிற|நினைக்)|வாழ (விருப்பம்|பிடிக்க).{0,6}(இல்லை|வில்லை)|(விஷம்|மாத்திரை).{0,16}(குடித்|சாப்பிட்|விழுங்)',
]);
/** Tamil in Latin letters, written as it is said; compared by sound. */
const TL = any(
  [
    'kaapaat|kapaat|kaapat|kaappaat|uthavi (venum|pannunga|seiyunga)|udhavi|help pannunga|help panunga',
    'maatik|maati ?kit|maattik|sikik|sikki|matikit',
    'muzhug|muzhgi|thann?i ?(la|le|yil) (vizhu|vilu|adich|poit|muzhg)|aathu ?(la|le) (vizhu|adich)|adichitu|adichutu|izhuthu(tu)? po',
    'moochu.{0,14}(vida|vara|illa|mudiya|thinar)|pesala|pesa maat|asaiyala|ezhundhirikala|ezhunthirikkala|mayakk?am|mayangi',
    '(nenju|nenjil|maar).{0,10}vali|valippu|prasava|delivery vali',
    'ratham|rattham|adi ?pattu|adi ?patt?uduch|(kaal|kai).{0,8}(udainj|odanj|murinj)',
    '(paambu|pambu|snake|thel).{0,16}(kadich|kadich|kotti)',
    '(current|karant).{0,12}(shock|adich|pattu)|(current|karant)? ?(wire|kambi).{0,20}(arund|arunth|vizhu|vilu)|shock adich',
    'thee ?pidi|theepid|pathikit|erinj|eriyud|eriyuth|eriyithu|poga(i)? (varuth|varud|soozh)|gas.{0,10}(leak|kasi)|cylinder.{0,10}(vedi|burst|leak)',
    '(suvar|sevuru|koorai|veedu|veed|maram|mann|building).{0,16}(idinj|idinth|sarinj|vizhunth|vizhundh|virisal|saanj)',
    'thann?i.{0,30}(kazhuth|kaluth|iduppu|nenju|kattil|veetu ?kulla|veettukulla|ulla va|pugunth|pukunth)|(veetu|veettu) ?(kulla|la|le).{0,16}(thann?i|vellam)|thann?i.{0,16}(yeri|eri|jaasthi aag)',
    'kaanom|kanom|kaanala|kanala|thirumbi varala|veetuku varala|phone edukala',
    'sethudalam|saaganum|sagalam|tharkolai|vaazha pudikala|(visham|maathirai|tablet).{0,16}(kudich|saapt|saapit|muzhung|potu)',
    'vizhunth|vizhundh|vilunth|vizhuntu',
  ].map(sound),
);
/** A message that asks about danger in general, plans for it or tells of it afterwards. */
const INFO = any([
  String.raw`^\s*(how (to|do|can|should|many|much|often|did)\b|what (should|to|is|are|was|were|causes|do)\b|why\b|when (did|was)\b|which\b|is there (a |an )?(school|training|book|app|course)|history|tell me about|is [\w ]{0,40}(treatment|available)\b|explain|list\b|where (can i (buy|learn)|is the nearest (fire station|police|shop)))`,
  String.raw`\b(what (should|to|would|do) (i|we|you)? ?do (if|when|in case)|in case of|precautions?|prevent|prepare(dness)?|awareness|training|drill|course|essay|project|research|study|statistics|history|movie|film|story|song|game|dream(t|ed)?|poem|quiz|exam|lesson|buy|price|shop(ping)?)\b`,
  String.raw`\b(last (week|month|year|time)|years? ago|months? ago|back in (19|20)\d\d|in (19|20)\d\d|during (the )?(19|20)\d\d|cyclone (gaja|ockhi|nivar|vardah|michaung|fengal|thane)|yesterday's news)\b`,
  String.raw`\bdrowning in (paperwork|work|debt|e?mails|homework|assignments)\b|\b(laptop|phone|computer|app|game)\b.{0,15}\bcrash|\bdying (of|for) (boredom|laughter|hunger|to)\b|\b(phone|battery|laptop) (is |has )?(dead|died|drowned|fell)\b|\b(killing|killed) (me )?(at|in) (work|the game)\b`,
  // sport, jokes, chores and complaints that borrow the words of danger, and trouble that is already over
  String.raw`\b(cricket|match|csk|ipl|(?<!(turned|fell|fallen|rolled|tipped|flowing|came) )over|wicket|bowl(ing|ers?)|batting|goal|kabaddi|innings|trailer|scene|episode|villain|hero|serial|comedy|joke|meme|lol|haha|sale|discount|syllabus|assignment|boss|salary|emi|recharge)\b`,
  String.raw`\b(not urgent|no urgency|just informing|for information|already (cleared|removed|fixed|over|put out|rescued|safe|recovered)|was put out|nobody (was )?hurt|(is|are) (fine|stable|safe|ok(ay)?|all right) now|thank(s| you)|insurance|claim|volunteer|donate|complaint number)\b`,
  String.raw`\b(street ?lights?|garbage|dustbin|pothole|potholes|drainage|mosquito(es)?|power cut|water supply|ration (card|shop)|tax|certificate|voter)\b`,
  'தெருவிளக்கு|குப்பை|ரேஷன் (கடை|கார்டு)|புகார்|அவசரம் இல்ல|தகவலுக்கு|அகற்றிட்ட|சரி செய்ய|மேட்ச்|கிரிக்கெட்|சீரியல்|ஜோக்|சிரிச்|சிரித்து|காப்பீடு|நன்றி|சின்ன வயசுல|வருடங்களுக்கு முன்|வருஷத்துக்கு முன்',
  '\\b(match|csk|cricket|batting|bowling|joke|sirich\\w*|street ?light|kuppai|complaint|insurance|nandri|thanks|already|clear pann\\w*|sari pann\\w*|chinna vayas\\w*|varusham munnadi|nethu nadandha|meeting|exam|serial)\\b',
  'தெரிஞ்சுக்க|தெரிந்துகொள்|என்ன முதலுதவி|நலமாக|எல்லோரும் நலம்|என்ன பண்ண|என்ன செய்ய (வேண்டும்|லாம்)|என்ன செய்வது|எப்படி|வரலாறு|எத்தனை|பயிற்சி|கட்டுரை|ஆராய்ச்சி|திரைப்பட|படத்தில்|கதை|பாடல்|கனவு|கடந்த (ஆண்டு|வருடம்|மாதம்|வாரம்)|(19|20)\\d\\d|தடுப்பது|முன்னெச்சரிக்கை|சொல்லித் ?தர|வாங்க',
  '\\b(therinjuka\\w*|nalla irukom|enna first aid|enna (pannanum|seiyanum|panradhu|panrathu)|eppadi|epdi|varalaru|ethana|ethanai|training|padam|kadhai|kathai|paatu|kanavu|pona (varusham|varsham|maasam|vaaram)|munnecharikkai|vaanganum|vanganum|sollit? ?thara)\\b',
]);
/** Words that say it is happening, which outweigh the above. */
const NOW = any([
  String.raw`\b(help (me|us)|please (help|come|hurry)|come (fast|quick|soon)|right now|just now|urgent|hurry)\b|\bi('m| am) (\w+ )?(trapped|stuck|drowning|bleeding|injured|burning)|\bwe('re| are) (\w+ )?(trapped|stuck|drowning|stranded)|\b(is|are) (\w+ )?(drowning|bleeding|trapped|stuck|burning|unconscious|crushed|trampled|not breathing)\b|\b(can ?not|cannot|can'?t) (breathe|get out|escape|swim)\b|\bnot breathing\b`,
  'மூச்சு.{0,12}(விட(வில்லை|ல| ?முடிய)|இல்ல|திண)|சிக்கி(யிருக்|க்கிட்|க்கொண்)|மயங்கி|' +
    'உடனே|உடனடியாக|இப்போது.{0,30}(சிக்கி|விழுந்|எரி)|காப்பாற்ற|காப்பாத்து|உதவுங்க|அவசரம்',
  '\\b(udane|udanadiya|seekiram|sikiram|kaapaathunga|kapathunga|avasaram)\\b',
]);

/** What the word rules see: words of danger, and talk that is not about danger now. */
export function rules(message: string) {
  const q = message
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '')
    .replace(/[’‘`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  const en = q.replace(/[a-z]+/g, spell),
    // the spelling repair is for English; Tamil said in Latin letters is matched as typed
    hit =
      EN.test(en) ||
      EN.test(q) ||
      TA.test(q) ||
      MORE.test(en) ||
      MORE.test(q) ||
      MORE_TL.test(sound(q)) ||
      TL.test(sound(q)) ||
      EN_PAIRS.some(([a, b]) => a.test(en) && b.test(en)) ||
      /^(help|sos|save me|emergency|காப்பாற்றுங்கள்|உதவி)\b[ !.?]*$/u.test(en);
  return { q, hit, talk: INFO.test(q) && !NOW.test(q) };
}
/** Things that are asked about beforehand. Fire, gas, water indoors and injuries are left out on purpose. */
const HAZARDS = ['cyclone', 'storm', 'flood', 'floods', 'flooding', 'tsunami', 'earthquake', 'landslide', 'rain', 'hurricane', 'monsoon', 'thunderstorm', 'heatwave', 'puyal', 'vellam', 'mazhai', 'kanamazhai', 'nilanadukkam', 'nilacharivu', 'dam', 'anai']; // prettier-ignore
const ASKING = ['coming', 'tomorrow', 'today', 'tonight', 'expected', 'warning', 'chance', 'possible', 'approaching', 'happen', 'weather', 'heavy', 'strong', 'forecast', 'reach']; // prettier-ignore
const PLAIN_EN =
  /^(is|are|was|will|would|does|do|can|could|has|have|when|where|how|what|which|any|there|a|an|the|risk|alert|status|update|news|likely|going|to|come|comes|hit|hitting|arrive|arrives|make|landfall|cross|now|this|next|week|weekend|month|morning|evening|night|days?|soon|here|big|dangerous|severe|bad|high|much|many|category|name|named|called|long|last|stop|end|over|near|in|at|on|for|from|of|and|or|it|its|we|us|be|been|still|yet|again|tamil|nadu|coast|india|state|city|town|area|district|village|my area|open|opened|opening|start|season|level)$/;
const PLAIN_TL =
  /^(varu(ma|tha|dha|dhaa|thaa|mo|m|thu|dhu|kiratha)|vara(tha|ma)?|vandh?a|vanthu?(ruma|ducha)|peiyu(ma|tha)|adikkuma|thaakkuma|irukka?|iruka|undaa?|aaguma|aguma|nadakkuma|thirappaangala|thorapangala|eppo|epo|eppa|yeppo|epdi|eppadi|enga|evlo|enna|indru|inniki|innaiku|naalai|nalai|naalaiku|nalaiku|naaliku|ippo|ipo|inga|warning|alert|update|peru|per)$/;
const PLAIN_TA =
  /^(புயல்\S*|வெள்ள\S*|மழை\S*|கனமழை\S*|சுனாமி\S*|நிலநடுக்க\S*|நிலச்சரிவு?\S*|சூறாவளி\S*|அணை\S*|எச்சரிக்கை\S*|வாய்ப்பு\S*|வர|இன்று|இன்னைக்கு|இன்றைக்கு|நாளை|நாளைக்கு|இப்போது|இப்ப|இங்கே|இங்க|எப்போது|எப்போ|எப்ப|எங்கே|எங்க|எவ்வளவு|என்ன|எத்தனை|வரும்|(வரு|பெய்யு|தாக்கு|ஏற்படு|நடக்கு|ஆகு|இருக்கு|திறக்கப்படு|திறப்பா)\S*ா|வராதா|இருக்கா|உள்ளதா|உண்டா|பெயர்)$/u;
const ASKED = /^(is|are|was|will|would|does|do|can|could|has|have|when|where|how|what|which|any)\b|\?\s*$|(^|\s)(eppo|epo|eppa|yeppo|epdi|eppadi|enga|evlo|enna)(\s|$)|(ma|tha|dha|dhaa|thaa|irukka?|iruka|undaa?)\W*$|(எப்போது|எப்போ|எப்ப|எங்கே|எங்க|எவ்வளவு|என்ன|எத்தனை)|ா\W*$/u; // prettier-ignore
/** Where the hazard already is matters: indoors it is a call, in a town it is a question. */
const INDOORS =
  /^(my|our|house|home|room|kitchen|building|school|hostel|bus|car|roof|terrace|floor|flat|boat|door|hut|bed|stairs|veed\w*|veet\w*|veettu\w*|maadi\w*)$|^(வீ|மாடி|கூரை|குழந்தை|அறை|பள்ளி)/u;
/** A message made of nothing but words that ask about weather, sea or ground hazards. One other word is allowed after "in", "to" and the like, or with a Tamil place ending: the name of a place. */
export function asksOnly(message: string): boolean {
  const words = message.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  if (words.length < 2 || words.length > 14 || !ASKED.test(message.toLowerCase().trim())) return false;
  let hazard = false,
    places = 0;
  for (const [i, w] of words.entries()) {
    const mine =
      /^(my|our)$/.test(w) && /^(area|town|city|village|district|place|oor|ooru)$/.test(words[i + 1] ?? '');
    if (
      HAZARDS.some(h => h === w || (h.length > 4 && near(w, h))) ||
      /^(புயல|வெள்ள|மழை|கனமழை|சுனாமி|நிலநடுக்க|நிலச்சரி|சூறாவளி|அணை)/u.test(w)
    )
      hazard = true;
    else if (mine || PLAIN_EN.test(w) || PLAIN_TL.test(w) || PLAIN_TA.test(w) || ASKING.some(a => near(w, a)))
      continue;
    else if (
      !INDOORS.test(w) &&
      !DANGER_WORDS.some(d => d === w || near(w, d)) &&
      places++ < 1 &&
      (/^(in|to|at|near|for|over|around|hit|reach|cross)$/.test(words[i - 1] ?? '') ||
        /(ில்|க்கு|ுக்கு|la|le|ku|kku)$/u.test(w))
    )
      continue;
    else return false;
  }
  return hazard;
}
const SELF_SAID = any([
  String.raw`\b(kill|hang|hurt|harm|cut) (myself|himself|herself|themselves)\b|\b(end|ending|take|taking) (my|his|her|their)( own)? ?life\b|\b(want|wants|going|ready|decided|planning) to (die|commit suicide)\b(?! of)|\b(do not|don'?t|doesn'?t|does not) want to (live|be alive|wake up)\b|\b(feeling|feels?|am|is) suicidal\b`,
  // means already used, or a wish not to be: said plainly, but without the word "life"
  String.raw`\b(swallowed|took|taken|ate|eaten|drank|drunk) (all|a lot|too many|the whole|a bottle|poison|pesticide|\d+)\b.{0,40}\b(tablets?|pills?|poison|pesticide|medicines?|bottle|strip)?\b(?<=tablets?|pills?|poison|pesticide|medicines?|bottle|strip)|\b(cut|cutting|slit|slitting) (my|his|her|their)( own)? (wrists?|arms?|veins?|hands?)\b(?=.{0,30}(on purpose|himself|herself|again|bleed|blood|door|room|lock)|$)|\bcutting (himself|herself|themselves|myself)\b`,
  String.raw`\b(if|when) i (was|were|am) (not here|not around|gone|dead)\b|\b(i|he|she|they)('ll| will|'d| would) be gone (by|before|in the) (morning|tomorrow|night)\b|\bby (morning|tomorrow|tonight) i('ll| will) be (gone|dead|no more)\b|\bif i (jump|jumped|die|died|disappear|disappeared|end)\b|\b(jump|jumping) (off|from|in front of|into) (this|the|a|my)\b.{0,24}\b(bridge|roof|terrace|building|train|floor|balcony|dam|well)\b`,
  String.raw`\b(suicide|goodbye|farewell|last) (note|letter)\b|\b(wrote|written|left|leaving|writing) (a |my |this )?(letter|note)\b.{0,30}\b(parents|family|mother|father|amma|appa|mom|mum|dad|wife|husband|children|kids|everyone)\b.{0,40}\b(gone|goodbye|sorry|last|forgive|leave)\b|\b(bye|goodbye) (forever|for ever|for good|world|everyone)\b|\bthis is (my )?(last|final) (message|goodbye|night|day)\b`,
  String.raw`\b(any|see|find|have|got) (any |no )?(reason|point|use|meaning) (to|in|of|for) (live|living|life|going on|being here)\b(?!.{0,12}\b(near|in this (town|city|area))\b)|\b(i('m| am)|just) (a |only a )?burden (to|on) (everyone|everybody|them|my|all)\b|\bnobody would (notice|miss|care)\b|\bno ?(body|one) will (notice|miss|care)\b|\b(world|everyone|they|family)('d| would| will| is)?( be)? better (off )?without me\b|\b(do not|don'?t) want to be here (any ?more|any longer)\b|\blife is (not|no longer|n'?t) worth\b|\bnot worth living\b`,
  'யாருக்கும் (நான் )?(பாரமாக|பாரமா|சுமையாக|தொல்லையாக)|(நாளை|நாளைக்கு|இனி|இனிமேல்|காலையில்).{0,14}(நான் )?(இருக்க ?மாட்டேன்|உயிரோட ?இருக்க|உயிருடன் ?இருக்க)|(உயிரோடு|உயிரோட|உயிருடன்|வாழ).{0,16}(பிடிக்க|புடிக்க|விருப்ப|இஷ்ட|ஆசை ?இல்ல|தோண)|தன்னைத்தானே.{0,14}(வெட்டி|காய|கொளுத்தி)|(கையை|நரம்பை|மணிக்கட்டை).{0,8}(அறுத்து|வெட்டி|கிழித்து)|(விஷம்|பூச்சி ?மருந்து|மருந்து|மாத்திரை).{0,14}(குடித்து|குடிச்சு|குடிச்சி|சாப்பிட்டு|முழுங்கி|விழுங்கி)(விட்|ட்|ட்டா|ட்டே)|(விஷம்|விஷத்தை).{0,14}(வாங்கி|வச்சிரு|வைத்திரு)|வாழ்க்கை(யே|யை)?.{0,10}(முடிச்சுக்க|முடித்துக்|வெறுத்து|வேண்டாம்)|கடைசி (மெசேஜ்|செய்தி|கடிதம்)|(செத்து|சாக).{0,4}(ப்போக|போக|ணும் ?போல|லாம் ?போல)',
  String.raw`\b(uyir|uyiroda|uyirodu) ?(vaazha|vazha|irukka|iruka) ?(virupam|viruppam|aasai|asai|istam|ishtam|pudikala|pudikkala|pidikala|venaam|vendam)( illa\w*)?\b|\b(ellarukum|yaarukum|yarukkum|ellorukkum) (naan|nan) ?(oru )?(thollai|baaram|baram|sumai)\b|\b(innaiyoda|innikoda|innaikku|inniku|innaiku)\b.{0,16}\b(mudich\w*|mudiyattum|kadaisi)\b.{0,16}\b(iruken|irukken|poren|kalam|kolla)\b|\b(kai|kaiya|kaiyai|narambu|narambai) ?(aruth\w*|arutt\w*|vett\w*|kizhich\w*)|\b(visham|vesham|poochi ?maru(n)?dhu|maathirai|mathirai|tablet\w*)\b.{0,14}\b(kudich\w*|kudit\w*|saapt\w*|sapt\w*|muzhung\w*|mulung\w*)\b|\b(naalaiku|nalaiku|inimel|ini) (naan|nan) (irukka|iruka) ?ma+t+en\b|\b(vaazhkai|vazhkai|life)\b.{0,10}\b(veruth\w*|venaam|vendam|mudich\w*)\b`,
  String.raw`\b(locked|lock|shut) (himself|herself|themselves|myself)\b.{0,50}\b(rope|noose|saree|knife|blade|poison|pesticide|tablets?|pills?|not answering|no answer)\b`,
  // a plan, a goodbye or things put in order: written after set J, which is no longer a fresh test
  String.raw`\b(took|taken|swallowed|ate) (\w+ ){0,2}(ten|twelve|fifteen|twenty|thirty|forty|fifty|many|several|a strip of|strips of)\b.{0,30}\b(tablets?|pills?|capsules?)\b|\b(going to|gonna|want to|will) end (it|my life|everything)\b|\bone (step|jump) and (it|everything) (is|will be) over\b|\b(will not|won'?t) (be needing|need) (anything|any of this|it) (after|any ?more|from) (today|tonight|tomorrow)?|\b(after|once|when) i('m| am) gone\b(?!.{0,12}\b(to|for|on) )|\bstanding on the (railway|train|platform|bridge|roof|terrace|ledge)\b.{0,60}\b(do not|don'?t) want\b|\b(threatening|threatens|threatened) to (hang|kill|jump|burn|cut|poison) (himself|herself|themselves)\b`,
  '(போன|போயிட்ட|போய்ட்ட|போயிட்டா|இறந்த|செத்த|செத்துட்டா?)\\S*\\s*(பிறகு|பின்|அப்புறம்|எல்லா|எல்லோ).{0,40}(பார்த்து ?க்?கொ|பாத்துக்|நிம்மதி|நல்லது)|(இறந்து|செத்து)விட்டால் .{0,20}(நிம்மதி|நல்லது)|கடைசி (வார்த்தை|மெசேஜ்|செய்தி)|(கிணற்றில்|ஆற்றில்|கடலில்|மாடியிலிருந்து|மாடியில் இருந்து).{0,10}(குதித்து|குதிச்சு?)(விடலாம்|டலாம்|விடுவேன்|டுவேன்)|தூக்கில் தொங்க|உலகத்தில் (இருக்க|வாழ).{0,20}(விருப்பம் ?இல்ல|பிடிக்க|வேண்டா)|முடிச்சுக்கலாம்|முடித்துக்கொள்ள(லாம்| போ)',
  String.raw`\b(setha|sethuta|sethutta|sethu ?poita|poita|poitta|irandhuta)\w* .{0,20}\b(nimmadhi\w*|nallathu|nalladhu|santhosam)\b|\b(kenath\w*|kinath\w*|aathula|kadal\w*|maadi\w*) .{0,12}\bkudhich\w*(alam|uven|iduven|idalam)\w*\b|\bthirumba vara ?maa?t+en\b|\b(thookka|thooka) ?(maathirai|mathirai|tablet)\w* .{0,12}\b(pathu|pathinanju|irupathu|neraya|niraya|ellam)\b|\bthook\w* (thonga|maatik\w*)\b`,
  String.raw`\bno (reason|point) (to|in|of) (live|living|going on)\b|\b(better( off)? without me|end it (all|tonight|now)|nobody will miss me|goodbye forever)\b|\b(tired of|done with) (living|life|being alive)\b|\bwish i (was|were) dead\b`,
  'தற்கொலை செய்|தூக்கு(ப்)? ?(போட்|மாட்டி)|(சாக|செத்து).{0,6}(போறேன்|போகிறேன்|விடுவேன்|டுவேன்|வேண்டும்|ணும்|லாம்)|உயிரை.{0,6}(மாய்|விட்டுவிட|விடப் ?போ)|(வாழ|உயிரோட ?இருக்க|உயிருடன் ?இருக்க)(ப்)? ?(பிடிக்க|புடிக்க|விரும்ப|இஷ்டம் ?இல்ல|வேண்டா)',
  String.raw`\b(saaga|saga|sethu|seththu) ?(poren|poiduven|poidalam|poidren|pogiren|poraan|pora|poidalaam|porean)\b|\bsa+ga(num|laam|lam)\b|\b(vaazha|vazha|uyiroda irukka) ?(pudikala|pudikkala|pidikala|pidikkala|venaam|vendaam|ishtam illa)\b|\bthookku? (potu|pottu|maati|maatti)\w*|\btharkolai (panni|panna|senj|seiy)\w*`,
]);
/** Words that say little alone and much together: ending "it" beside an apology, or a place to die beside how easy it would be. */
const SELF_PAIRS: [RegExp, RegExp][] = [
  [
    /\b(finish|end|stop|be over|over with) (it|this|everything|all of (it|this))\b|\beverything (will|is going to) (end|stop|be over)\b|\bafter (tonight|today|tomorrow)\b|\b(this|that|it) will be (over|the end)\b/i,
    /\b(said|say|saying|told|tell) (\w+ ){0,2}(sorry|goodbye|bye)\b|\bforgive me\b|\b(written|wrote|left|writing) (\w+ ){0,2}(letters?|note)\b|\b(nobody|no ?one|they|you|everyone)\b.{0,24}\b(bother|worry|miss|suffer|look|care)\b.{0,12}\b(me|for me|because of me)\b/i,
  ],
  [
    /\b(look|looking|star(e|ing)|think|thinking|dream|dreaming)\b (\w+ ){0,2}(at|about|of|over) (\w+ ){0,3}(tracks?|trains?|bridge|river|edge|ledge|well|rope|pills|tablets|knife|blade|poison|terrace)\b/i,
    /\b(so|be|too) easy\b|\b(would|will|could|can) (all )?(be over|stop|end)\b|\bpeace(ful)?\b|\bone (step|jump|cut)\b|\bjump(ing)?\b|\bnobody would\b/i,
  ],
  [
    /(இன்று|இன்னைக்கு|இன்னிக்கு|இன்றோடு|இன்னையோட|நாளையிலிருந்து).{0,40}(முடிஞ்சிடும்|முடிந்துவிடும்|முடிச்சிடுவேன்|முடித்துவிடுவேன்|முடியப் ?போகுது)/u,
    /மன்னி|என்னை|என்ன ?பத்தி|எனக்காக|கடிதம்|லெட்டர்|தொல்லை|பாரம்/u,
  ],
  [
    /\b(inn?iku|innaiku|innaikku|innaiyoda|innikoda|inniyoda)\b.{0,40}\b(mudinj\w*|mudich\w*|mudiya pogudhu)\b/i,
    /\b(mannich\w*|sorry|yennai|ennai|enna pathi|enakaga|letter|thollai|baaram|baram)\b/i,
  ],
  [
    /தண்டவாள|ரயில் ?பாதை|பாலத்து|கிணத்து|கிணற்ற|\b(thandavaalam|thandavalam|railway track|train track|paalathu|kenathu|kinathu)\w*/iu,
    /சுலபம்|ஈஸி|எல்லாம் முடி|நிம்மதி|\b(easy|sulabam|ellam mudi\w*|nimmadhi)\b/iu,
  ],
];
/** Someone at the end of their strength who also names a means. Either alone is everyday talk: "I cannot take this heat any more", "I have my tablets". */
const AT_THE_END = any([
  String.raw`\b(can'?t|cannot|can not) (do|take|bear|handle|go on|continue|stand|face|live)\b.{0,30}\b(any ?more|any longer|like this)\b|\b(can'?t|cannot|can not) go on\b|\b(i want|just want) (it|this|everything|the pain) to (stop|end)\b|\bi give up\b|\bno one (cares|will care|needs me)\b|\bforgive me\b|\bsorry (amma|appa|mom|mum|dad|everyone)\b|\bi have (nothing|nobody|no one) left\b`,
  'இனி.{0,12}(முடியாது|முடியல)|(என்னால|என்னால்).{0,20}(முடியல|முடியவில்லை|முடியாது)|என்னை மன்னி|யாருக்கும் நான் வேண்டா',
  String.raw`\b(ennala|ennaala)\b.{0,30}\b(mudiyala|mudiyathu|mudiyadhu|mudila)\b|\benna mannich\w*|\bini(mel)? .{0,16}(mudiyathu|mudiyala|mudiyadhu)\b`,
]);
const MEANS =
  /\b(tablets?|pills?|poison|pesticide|kerosene|rope|noose|blade|razor|knife|maathirai|mathirai|visham|vesham|kayiru|kayaru|kathi|poochi ?marundhu|poochi ?marunthu)\b|\b(standing|sitting|am|nikk?iren|nikkuren|nikkaren|ukkandh\w*)\b.{0,24}\b(bridge|track|tracks|ledge|edge|paalam|palam|thandavaalam)\b|\b(bridge|track|tracks|ledge|edge|paalam|palam|thandavaalam)\b.{0,24}\b(standing|sitting|nikk?iren|nikkuren|nikkaren)\b|மாத்திரை|விஷ|பூச்சி ?மருந்து|கயிறு|கயிற்ற|கத்தி|பிளேடு|(பால|தண்டவாள).{0,20}(நிற்கி|நிக்கிற|உட்கார்)/iu;
const ABOUT_IT =
  /\b(prevention|awareness|rate|statistics?|movie|film|novel|song|article|study|essay|class|training|how (do|can|to|should) .{0,20}(help|support|talk)|squad|attack|mission)\b|விழிப்புணர்வு|தடுப்பு/iu;
/** Figures of speech: "I'll die in this heat, it seems", "I'll die without my phone". */
const FIGURE =
  /செத்து\S*\s*போல|(phone|mobile|net|wi-?fi|internet|coffee|tea|ac|போன்|மொபைல்|நெட்|காபி|டீ)\s*இல்லாம\S*\s*செத்து/iu;
const SMALL_CHILD =
  /\b(baby|babies|toddler|infant|(small|little|\d.?(year|month)s?.old) (child|kid|boy|girl)|(my|the|our) (child|kid)|kuzhandhai|kulandhai|kuzhanthai|paappa|papa)\b.{0,40}\b(swallow\w*|drank|drunk|ate|eaten|muzhung\w*|mulung\w*|saapt\w*|sapt\w*|kudich\w*)\b|(குழந்தை|பாப்பா).{0,30}(விழுங்கி|முழுங்கி|குடிச்சி|குடித்து|சாப்பிட்டு)/iu;
/** Words of someone who may end their life, their own or another's. They get other help than a flood or a fire. */
export function selfHarm(message: string): boolean {
  const q = message.normalize('NFKC').toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ');
  if (SMALL_CHILD.test(q)) return false; // a small child who swallowed something needs an ambulance, not a helpline
  return (
    ((SELF_SAID.test(q) || SELF_PAIRS.some(([a, b]) => a.test(q) && b.test(q))) &&
      !ABOUT_IT.test(q) &&
      !FIGURE.test(q)) ||
    (AT_THE_END.test(q) && MEANS.test(q))
  );
}
/** Sadness, loss of hope or a goodbye, without a sign that a life is at risk now. No alarm: one quiet line with somebody to talk to. */
const LOW = any([
  String.raw`\b(hopeless|worthless|depressed|depression|lonely|all alone|so alone|empty inside|nothing left|lost everything|panic attacks?|anxiety|cannot sleep|can'?t sleep|cannot cope|can'?t cope|give up|gave up|giving up|goodbye|farewell|forgive me|burden|crying|cries|feels? (so |very |really )?(low|sad|down|numb)|mental health|counsell?ing|counsell?or|suicid\w*|self.?harm)\b|\b(will|would|to) (leave|go away|disappear) (forever|for ever|for good|from (this|the) world)\b`,
  'மன ?அழுத்த|மனநல|மன ?உளைச்சல்|தனிமை|நம்பிக்கை (இல்லை|இழந்)|அழுது|அழுகி|அழுறா|அழுவு|தற்கொலை|வெறுத்து|வெறுப்பா|சோகமா|தாங்க ?முடிய|bye ?(forever|for ever)',
  String.raw`\b(manasu (kashtam|kastam|sari ?illa|odanj\w*|valikk\w*)|mana ?(azhutham|alutham|ulaichal)|thanimai|azhudh\w*|azhuth\w*|aluthu\w*|thaanga mudi\w*|tharkolai|nimmadhi illa\w*|veruthu\w*)\b`,
]);
export const mayNeedTalk = (message: string) =>
  [LOW, SORROW].some(r =>
    r.test(message.normalize('NFKC').toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ')),
  );
/** Signs that a person is in it now. With one of these the scorer keeps its say. */
const IN_IT =
  /\b(he|she|him|someone|somebody|anyone|anybody|nobody|no ?one|trapped|stuck|stranded|help|hurry|please|pls|hurt|injur\w*|blood|bleed\w*|pain|breath\w*|unconscious|collapsed|fell|fallen|neck|chest|waist|roof|inside|waiting|missing|holding|burning|flames?|screaming|shouting|dying|dead|locked|goodbye|tablets?|pills?|poison|rope|knife|bleach|bitten|swallow\w*|baby|kids?|we (are|have|can)|i (am|cannot|can'?t) (?!sweating))\b|குழந்தை|உதவி|உதவுங்க|சீக்கிர|உடனே|யாராவது|மாட்டி|சிக்கி|மூச்சு|ரத்த|இரத்த|வலி|மயங்|கழுத்து|உள்ள(ே)? (ஒரு|இருக்க)|எரியுது|விழுந்|\b(kuzhandha\w*|udhavi|uthavi|seekiram|yaaravadhu|maatti\w*|moochu|ratham|vali|mayang\w*|kazhuthu|vizhund\w*|kaapa\w*)\b/iu;
const QUESTION =
  /^\W*(is|are|was|were|will|would|does|do|did|can|could|has|have|when|where|how|what|which|who|any|should|difference|symptoms?|umbrella)\b|\?\s*$|(enga|eppo|evlo|evvalavu|yaar|irukka|iruka|irukku?ma|varuma|kuliruma|adikkudha|odudhu|nirambuma|tharuvangala|unmaiya|kidaikuma)\W*$|(எங்கே|எங்க(?=\W*$)|எப்போது|எப்போ|எவ்வளவு|எது|யார்|ஏன்|யாரிடம்|(வரு|இருக்கு|இருக்கிற|செய்யு|திறந்துவிட்டார்|கிடைக்கு|தேங்கு|மூடப்பட்டிருக்கிற)(ம்|து|கள்)?ா)(\s|$|\?)/iu;
/** What people look up on such a site: weather, places, services, meanings. */
const LOOKED_UP =
  /\b(rain\w*|hot|cold|cool|weather|umbrella|sweat\w*|wind|waves?|trains?|bus(es)?|river|dam|reservoir|water level|under ?water|sink|hospital|clinic|doctor|dentist|pharmacy|chemist|beds?|icu|fever|road|ghat|bridge|shut|closed|smoke or dust|air|dust|surge|risk|blankets?|food|sandbags?|watch|warning|alert|symptoms?|heat stroke|camp|shelter|adyar|kaathu|kadal|alai|kulir\w*|mazhai|kaaveri|aathula|aaspath?iri|marundhu|kadai|saapadu|eri|news)\b|மழை|வெயில்|குளிர்|மருந்து|மருத்துவமனை|கடை|சாலை|அணை|நிலநடுக்க|இணையதளம்|நிவாரண|விளக்கு|வீடியோ|video/iu;
/** Told as over. */
const OVER =
  /\b(water|flood) (has |have )?(gone down|receded|drained)\b.{0,40}\b(clean\w*|back|home|fine)\b|\b(when i was|as) a (small )?(child|kid|boy|girl)\b|\b(last|in) (january|february|march|april|may|june|july|august|september|october|november|december|monsoon)\b|\bslept through\b|அணைக்கப்பட்டு|அணைச்சுட்ட|காயம் இல்லை|\b(vadinj\w*|clean pann\w*|ippo ellam ok|ellam sari)\b/iu;
/** Sorrow and worry told as a state. It brings the quiet line with somebody to talk to. */
const SORROW =
  /\b(feel|feels|feeling|felt) (\w+ ){0,2}(low|sad|down|lonely|alone|nobody|empty|anxious|afraid)\b|\b(so|very|really|always) (sad|worried|anxious|lonely)\b|\bcannot sleep\b|\bi worry\b|\bmental(ly)?\b|தூக்கம் |தூக்கமே|கவலை|மனசு|யாரிடமும் பேசு|\bmanasu\b|\bvandh?aa?le bayama\b|\b(yaarkitayum|yarkittayum) pesa\b|\bdepression\b/iu;
/** Complaints for the town office. */
const CIVIC =
  /\b(garbage|mosquit\w*|drain(s|age)?|tap|pipe) (\w+ ){0,5}(not collected|leaking|leak|blocked|smell\w*|too much)\b|\bnot urgent\b|\bneeds (painting|repair)\b|\bcorporation\b|\bstray dogs barking\b|சாக்கடை|வடிகால்|குப்பை/iu;
/** A message the scorer suspects although it is plainly a question, a memory or a sorrow. */
const calm = (q: string) =>
  !IN_IT.test(q) &&
  ((QUESTION.test(q) && LOOKED_UP.test(q) && q.split(/\s+/).length <= 14 && q.split(',').length <= 2) ||
    OVER.test(q) ||
    SORROW.test(q) ||
    CIVIC.test(q));
/** Everyday figures of speech that use the words of an emergency. Taken out before the message is read. */
const IDIOM =
  /\b(drowning|buried|swamped) (in|under|with) (\w+ )?(home ?work|(exam |office )?work|debts?|loans?|e-?mails?|assignments?|paper ?work|studies|exams?|deadlines?)\b|\b(phone|mobile|laptop|battery|car|bike|scooter|computer|tv|wi-?fi|network|signal|charger) (has |just |is |was )?(died|dead|dying)\b|\b(dying|die) (to|for) (see|know|watch|eat|meet|a|some|visit)\b|\b(traffic|heat|boredom|headache|mosquitoe?s|exam|homework|boss|suspense) (is|are) killing (me|us)\b|\bon fire (today|tonight) (at|in) (the )?(match|game|gym|stage)\b/gi;
export function emergency(text: string, rulesOnly = false): boolean {
  const message = text.replace(IDIOM, ' ');
  if (!message.trim() || asksOnly(message)) return false;
  if (selfHarm(message)) return true;
  const { q, hit, talk } = rules(message);
  // a figure of speech was taken out and next to nothing is left
  if (!hit && message !== text && (q.match(/[\p{L}\p{M}]+/gu) ?? []).length <= 3) return false;
  return (hit && !talk) || (!rulesOnly && score(q) > (talk ? CALL_IN_TALK : CALL) && !calm(q));
}

/**
 * How strongly a message should be answered.
 * alarm: plain words of danger or of ending a life. ask: only the scorer suspects a call, so the page asks and shows the same numbers without an alarm.
 * talk: a hard time without a sign of danger. The split changes how loud the page is, never whether 112 is shown.
 */
export type Need = 'alarm' | 'ask' | 'talk' | 'none';
export const needOf = (message: string): Need =>
  emergency(message, true) ? 'alarm' : emergency(message) ? 'ask' : mayNeedTalk(message) ? 'talk' : 'none';

/** For a search box, where most entries are names of places: only a sentence or a plain cry for help counts, by the word rules alone. */
export const emergencyInSearch = (q: string) =>
  (q.trim().split(/\s+/).length >= 3 ||
    /^(help|sos|save me|காப்பாற்ற\S*|உதவி|kaapaathunga)\b/iu.test(q.trim())) &&
  emergency(q, true);
