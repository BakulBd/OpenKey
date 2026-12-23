/**
 * Everyday words and OpenKey's own practice sentences. Words that a layout cannot type with single
 * presses are left out when a text is made, so a list may contain accents.
 */
const LISTS = {
  en: `the of and to in is you that it he was for on are as with his they at be this have from or one had by
word but not what all were we when your can said there use an each which she do how their if will up other about
out many then them these so some her would make like him into time has look two more write go see number no way
could people my than first water been call who oil its now find long down day did get come made may part over new
sound take only little work know place year live me back give most very after thing our just name good sentence man
think say great where help through much before line right too mean old any same tell boy follow came want show also
around form three small set put end does another well large must big even such because turn here why ask went men
read need land different home us move try kind hand picture again change off play spell air away animal house point
page letter mother answer found study still learn should world high every near add food between own below country
plant last school father keep tree never start city earth eye light thought head under story saw left few while
along might close something seem next hard open example begin life always those both paper together got group often
run important until children side feet car mile night walk white sea began grow took river four carry state once
book hear stop without second late miss idea enough eat face watch far really almost let above girl sometimes
mountain cut young talk soon list song being leave family body music color stand sun question fish area mark dog
horse bird problem complete room knew since ever piece told usually friend easy heard order red door sure become
top ship across today during short better best however low hour black product happen whole measure remember early
wave reach listen wind rock space cover fast several hold himself toward five step morning pass vowel true hundred
against pattern slow center love person money serve appear road map science rule govern pull cold notice voice fall
power town fine certain fly unit lead cry dark machine note wait plan figure star box noun field rest correct able
pound done beauty drive stood contain front teach week final gave green quick develop sleep warm free minute strong
special mind behind clear tail produce fact street inch lot nothing course stay wheel full force blue object decide
surface deep moon island foot yet busy test record boat common gold possible plane age dry wonder laugh thousand
ago ran check game shape yes hot brought heat snow bed bring sit perhaps fill east weight language among`,
  de: `und die der in den das nicht von sie ist des sich mit dem dass er es ein ich auf so eine auch als an nach
wie im für man aber aus durch wenn nur war noch werden bei hat wir was wird sein einen welche sind oder um haben
einer mir über ihm diese einem ihr uns da zum kann doch vor dieser mich ihn du hatte seine mehr am denn nun unter
sehr selbst schon hier bis habe ihre dann ihnen seiner alle wieder meine zeit gegen vom ganz einzelnen wo muss ohne
eines können sei ja wurde jetzt immer seinen wohl dieses ihren würde diesen sondern weil welcher nichts diesem alles
waren will viel mein also soll worden lassen dies machen ihrer weiter leben recht etwas keine seinem ob dir allen
großen jahre weise müssen welches wäre erst einmal mann hätte zwei dich allein herren während anders liebe wasser
haus stadt licht hand auge weg tag nacht kopf frage antwort arbeit freund kinder schule buch brot garten straße`,
  es: `de la que el en y a los se del las un por con no una su para es al lo como o pero sus le ha me si sin sobre
este ya entre cuando todo esta ser son dos fue era muy hasta desde mucho donde quien parte vida otro tiempo cada
casa forma mismo hacer hombre mundo mujer agua lugar noche mano cosa trabajo ciudad momento padre madre gente
problema nombre punto caso manera libro amigo grupo fuerza tierra historia luz calle puerta camino idea palabra
cuerpo hijo pueblo escuela verdad nada siempre nunca ahora mejor grande nuevo primero poco bueno hoy ayer lejos
cerca arriba abajo comer beber leer escribir hablar vivir abrir cerrar correr saltar jugar mirar tomar llegar niño
mañana año español señal sueño`,
  fr: `de la le et les des en un du une que est pour qui dans a par plus pas au sur ne se ce il sont avec ou son
lui nous comme mais on leur bien peut sans elle deux aussi tout faire cette entre sous donc autre temps monde vie
jour homme femme main eau maison ville travail question point place nom livre ami groupe force terre histoire porte
chemin mot corps enfant jamais toujours souvent encore maintenant mieux grand nouveau petit bon loin haut bas manger
boire lire parler vivre ouvrir fermer courir sauter jouer regarder prendre arriver soir matin rue table fleur arbre
soleil lune ciel mer pluie vent neige feu chat chien oiseau été école père mère frère à où très après même`,
  pt: `de a o que e do da em um para com uma os no se na por mais as dos como mas ao ele das seu sua ou quando
muito nos eu isso pela pelo ela entre depois sem mesmo aos seus quem nas me esse eles num nem suas meu numa minha
elas qual lhe deles essas esses pelas este dele tu te vida tempo casa mundo dia homem mulher mão água cidade
trabalho lugar noite nome livro amigo grupo terra porta caminho palavra corpo filho escola verdade nada sempre nunca
agora melhor grande novo primeiro pouco bom hoje ontem longe perto cima baixo comer beber ler escrever falar viver
abrir fechar correr jogar olhar tomar chegar sol lua mar chuva vento fogo gato rua mesa flor`,
  ru: `и в не на я быть он с что а по это она этот к но они мы весь который из у то за свой её так же от сказать
для ты говорить год себя мочь человек время если сам когда другой вот наш самый мой день жизнь рука первый очень два
только его или уже один тоже нет ещё бы до даже после дело раз где там под можно ну какой есть тут большой новый
знать стать дом слово место лицо друг глаз вопрос сторона страна мир случай голова ребёнок сила конец вид город земля
вода отец мать час книга ночь стол дорога окно свет утро вечер деньги школа работа правда история имя идти думать
видеть хотеть стоять жить делать взять писать читать играть слушать понять помнить любить давать найти сделать`,
} as const;

export type WordLang = keyof typeof LISTS;
export const WORD_LANGS: Record<WordLang, string> = {
  en: 'English',
  de: 'Deutsch',
  es: 'Español',
  fr: 'Français',
  pt: 'Português',
  ru: 'Русский',
};
export const isWordLang = (v: unknown): v is WordLang =>
  typeof v === 'string' && Object.hasOwn(LISTS, v);

export const words = (lang: WordLang): string[] => [...new Set(LISTS[lang].split(/\s+/))];

export const SENTENCES: readonly string[] = [
  'Rest your fingers on the middle row and let them come home after every key.',
  'A steady rhythm beats a fast start with many corrections.',
  'The bus was late, so we walked along the river and talked about the summer.',
  'Look at the screen, not at your hands, even when it feels slow at first.',
  'She fixed the old radio with a drop of glue, a new fuse and a lot of patience.',
  'Good tea needs hot water, five quiet minutes and somebody to share it with.',
  'Every keyboard sounds different, but the letters always wait in the same place.',
  'He wrote the whole letter by hand, then typed it again before breakfast.',
  'The market opens at dawn, when the fish is fresh and the streets are still cool.',
  'Small steps every day take you further than one long run at the weekend.',
  'Rain fell on the tin roof all night and nobody wanted to get up.',
  'Keep your wrists straight, your shoulders low and your elbows close to your sides.',
  'They painted the fence green, the door yellow and the cat by accident.',
  'If you miss a key, slow down until your finger knows the way again.',
  'My grandmother kept her recipes in a blue tin box under the kitchen stairs.',
  'The train crossed the bridge just as the sun came over the hills.',
  'A clean desk, a cup of coffee and an empty page: what more do you need?',
  'We counted the stars until we lost track, and then we started over.',
  'Jazz music played quietly while the baker mixed flour, eggs, milk and honey.',
  'It took six weeks to learn the tune and one evening to play it for everyone.',
];
